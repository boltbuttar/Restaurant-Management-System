import { describe, expect, it } from "vitest";
import { fillTemplate, NOTIFICATION_KINDS, NOTIFICATIONS, sampleValues, unknownPlaceholders } from "@/domain/notifications";
import { axisTicks, change, chartBuckets, itemsCsv, parseRange, peakHours, type Report } from "@/domain/report";
import { isSafeHref, parseRichText } from "@/domain/rich-text";
import { readWebsite } from "@/domain/website";
import { postSchema } from "@/lib/validation/content";
import { generalSchema, hoursSchema, orderingSchema, templateSchema } from "@/lib/validation/settings";

describe("report ranges", () => {
  const today = "2026-03-10";
  it("understands presets, including last month across a year end", () => {
    expect(parseRange({ range: "7d" }, today)).toMatchObject({ from: "2026-03-04", to: today });
    expect(parseRange({ range: "last-month" }, today)).toMatchObject({ from: "2026-02-01", to: "2026-02-28" });
    expect(parseRange({ range: "last-month" }, "2026-01-15")).toMatchObject({ from: "2025-12-01", to: "2025-12-31" });
  });
  it("orders custom dates and falls back on nonsense or more than a year", () => {
    expect(parseRange({ from: "2026-02-10", to: "2026-02-01" }, today)).toEqual({ key: "custom", from: "2026-02-01", to: "2026-02-10" });
    for (const sp of [{ from: "2026-02-31", to: today }, { from: "x", to: "y" }, { from: "2020-01-01", to: today }, { from: ["2026-01-01"], to: today }]) {
      expect(parseRange(sp, today).key).toBe("30d");
    }
  });
  it("compares, and says so when there is nothing to compare with", () => {
    expect(change(150, 100)).toBe(0.5);
    expect(change(5, 0)).toBeNull();
  });
});

describe("report charts", () => {
  it("picks round gridlines that cover the maximum", () => {
    expect(axisTicks(930)).toEqual([0, 250, 500, 750, 1000]);
    expect(axisTicks(0)).toEqual([0]);
    for (const max of [1, 7, 99, 101, 4321]) expect(axisTicks(max).at(-1)).toBeGreaterThanOrEqual(max);
  });
  it("groups long ranges by week without losing sales", () => {
    const days = Array.from({ length: 90 }, (_, i) => ({ day: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), orders: 1, net_cents: 100 }));
    const b = chartBuckets(days);
    expect(b).toHaveLength(13);
    expect(b.reduce((s, x) => s + x.net_cents, 0)).toBe(9000);
    expect(chartBuckets(days.slice(0, 30))).toHaveLength(30);
  });
  it("averages peak hours per weekday", () => {
    // Two Mondays (2 and 9 March) and one Tuesday.
    const p = peakHours([{ weekday: 1, hour: 18, orders: 10 }, { weekday: 2, hour: 20, orders: 6 }], "2026-03-02", "2026-03-09")!;
    expect(p.columns).toEqual([18, 19, 20]);
    expect(p.rows.find((r) => r.weekday === 1)!.cells).toEqual([5, 0, 0]);
    expect(p.max).toBe(6);
  });
  it("keeps spreadsheet formulas out of exports", () => {
    const csv = itemsCsv({ items: [{ name: "=HYPERLINK(1)", category: null, quantity: 2, cents: 1250 }] } as unknown as Report);
    expect(csv).toContain("12.50");
    expect(csv).not.toMatch(/(^|,)"?=/m);
  });
});

describe("notification wording", () => {
  it("has valid defaults for every email", () => {
    for (const k of NOTIFICATION_KINDS) {
      const d = NOTIFICATIONS[k].defaults;
      expect(templateSchema(k).safeParse({ ...d, isEnabled: true }).success, k).toBe(true);
      expect(fillTemplate(`${d.subject} ${d.heading} ${d.body}`, sampleValues(k))).not.toMatch(/\{\w+\}/);
    }
  });
  it("finds placeholders an email can't fill", () => {
    expect(unknownPlaceholders("order_ready", "Hi {first_nam}")).toHaveLength(1);
  });
  it("doesn't expand placeholders inside guest-provided values", () => {
    const key = NOTIFICATIONS.order_confirmed.uses[0];
    expect(fillTemplate(`Hi {${key}}`, { [key]: `{${key}} {restaurant}`, restaurant: "X" })).toBe(`Hi {${key}} {restaurant}`);
  });
});

describe("rich text", () => {
  it("parses headings, lists, quotes and inline marks", () => {
    const b = parseRichText("## Title\nIntro **bold** and *soft*\n- one\n- [two](/menu)\n\n> said\n\n1. first");
    expect(b.map((x) => x.type)).toEqual(["h2", "p", "ul", "quote", "ol"]);
    expect(b[2]).toMatchObject({ items: [[{ text: "one" }], [{ type: "link", href: "/menu" }]] });
  });
  it("never links to scripts or other sites by accident, and keeps HTML as text", () => {
    for (const bad of ["javascript:alert(1)", "JaVaScRiPt:x", "data:text/html,x", "//evil.test", "vbscript:x"]) expect(isSafeHref(bad), bad).toBe(false);
    expect(parseRichText("[x](javascript:alert)")[0]).toMatchObject({ content: [{ type: "text" }] });
    expect(parseRichText("<script>1</script>")).toEqual([{ type: "p", content: [{ type: "text", text: "<script>1</script>" }] }]);
  });
  it("copes with hostile input quickly", () => {
    const t = performance.now();
    parseRichText("*".repeat(30_000));
    parseRichText("[".repeat(30_000));
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe("settings validation", () => {
  const h = (weekday: number, opensAt: string, closesAt: string) => ({ weekday, opensAt, closesAt });
  it("accepts split days and late nights, rejects overlaps", () => {
    expect(hoursSchema.safeParse([h(1, "11:00", "14:00"), h(1, "17:00", "01:00"), h(2, "11:00", "22:00")]).success).toBe(true);
    expect(hoursSchema.safeParse([h(1, "11:00", "15:00"), h(1, "14:00", "20:00")]).success).toBe(false);
    expect(hoursSchema.safeParse([h(5, "18:00", "02:00"), h(6, "01:00", "05:00")]).success).toBe(false);
    expect(hoursSchema.safeParse([h(6, "18:00", "02:00"), h(0, "01:00", "05:00")]).success).toBe(false); // across the week's end
    expect(hoursSchema.safeParse([h(1, "11:00", "11:00")]).success).toBe(false);
  });
  it("turns percentages into basis points exactly", () => {
    const base = { serviceCharge: "0", onlineOrdering: true, tableOrdering: true, pickupLeadMinutes: "20", slotIntervalMinutes: "15", pickupHorizonHours: "24", lateOrderMinutes: "15" };
    expect(orderingSchema.parse({ ...base, taxRate: "8.25" })).toMatchObject({ taxRate: 825, slotIntervalMinutes: 15 });
    expect(orderingSchema.parse({ ...base, taxRate: "1.15" }).taxRate).toBe(115);
    expect(orderingSchema.parse({ ...base, taxRate: "8.875" }).taxRate).toBe(887.5); // New York City
    for (const taxRate of ["", "-1", "8.25555", "26", "8,25", "8."]) expect(orderingSchema.safeParse({ ...base, taxRate }).success, taxRate).toBe(false);
    expect(orderingSchema.safeParse({ ...base, taxRate: "8", pickupLeadMinutes: "" }).success).toBe(false);
  });
  it("only stores https links", () => {
    for (const googleUrl of ["javascript:alert(1)", "http://x.test", "g.page/x"]) {
      expect(generalSchema.shape.googleUrl.safeParse(googleUrl).success, googleUrl).toBe(false);
    }
    expect(readWebsite({ website: { googleUrl: "javascript:alert(1)", priceRange: "free" } })).toMatchObject({ googleUrl: "", priceRange: "$$" });
    expect(readWebsite(null).headline).toBeTruthy();
  });
  it("rejects cover paths outside storage", () => {
    expect(postSchema.shape.coverPath.safeParse("../../x.webp").success).toBe(false);
  });
});
