import { describe, expect, it } from "vitest";
import { computeTotals, priceCart, type CartMenuItem } from "@/domain/cart";
import { asapAvailable, isOpenAt, isValidPickupTime, pickupSlots, weeklyHours, type HoursRow } from "@/domain/hours";

const TZ = "America/Chicago";
// Tue 2026-12-15 16:00 Chicago = 22:00 UTC (CST, UTC-6)
const TUE_4PM = new Date("2026-12-15T22:00:00Z");

const burger: CartMenuItem = {
  id: "burger",
  name: "Smash Burger",
  priceCents: 1200,
  isAvailable: true,
  taxExempt: false,
  prepStation: "grill",
  categoryActive: true,
  categoryWindow: null,
  schedulePrices: [{ scheduleId: "hh", isActive: true, weekdays: [2, 3, 4, 5], start: "15:00", end: "18:00", priceCents: 900 }],
  modifierGroups: [
    { id: "size", name: "Size", minSelect: 1, maxSelect: 1, options: [
      { id: "reg", name: "Regular", priceDeltaCents: 0, isAvailable: true },
      { id: "lg", name: "Large", priceDeltaCents: 250, isAvailable: true },
    ] },
    { id: "extras", name: "Extras", minSelect: 0, maxSelect: 2, options: [
      { id: "bacon", name: "Bacon", priceDeltaCents: 200, isAvailable: true },
      { id: "egg", name: "Egg", priceDeltaCents: 150, isAvailable: false },
    ] },
  ],
};
const lemonade: CartMenuItem = { ...burger, id: "lemonade", name: "Lemonade", priceCents: 400, taxExempt: true, schedulePrices: [], modifierGroups: [] };
const items = new Map([burger, lemonade].map((i) => [i.id, i]));
const base = { items, now: TUE_4PM, pickupAt: TUE_4PM, timeZone: TZ, taxRateBps: 825, serviceChargeBps: 0, tip: { kind: "none" } as const };

describe("computeTotals", () => {
  it("handles three-decimal US rates such as New York City's 8.875%", () => {
    const tax = (cents: number) => computeTotals([{ lineTotalCents: cents, taxExempt: false }], 887.5, 0, { kind: "none" }).taxCents;
    expect([tax(1000), tax(400), tax(1399)]).toEqual([89, 36, 124]);
  });
  it("taxes only non-exempt lines, rounds half-up once, never taxes tips", () => {
    const t = computeTotals([{ lineTotalCents: 1000, taxExempt: false }, { lineTotalCents: 500, taxExempt: true }], 825, 0, { kind: "percent", percent: 20 });
    expect(t).toEqual({ subtotalCents: 1500, serviceChargeCents: 0, taxCents: 83, tipCents: 300, totalCents: 1883 });
  });

  it("taxes the service charge", () => {
    const t = computeTotals([{ lineTotalCents: 10_000, taxExempt: false }], 1000, 1800, { kind: "none" });
    expect(t).toMatchObject({ serviceChargeCents: 1800, taxCents: 1180, totalCents: 12_980 });
  });
});

describe("priceCart", () => {
  it("applies the happy-hour price at order time plus modifiers, in menu order", () => {
    const r = priceCart({ ...base, lines: [{ itemId: "burger", optionIds: ["bacon", "lg"], quantity: 2 }] });
    expect(r.ok).toBe(true);
    expect(r.lines[0]).toMatchObject({ unitPriceCents: 900 + 250 + 200, lineTotalCents: 2700, specialPrice: true });
    expect(r.lines[0].modifiers.map((m) => m.name)).toEqual(["Large", "Bacon"]);
  });

  it("uses the regular price outside the window", () => {
    const monday = new Date("2026-12-14T22:00:00Z");
    const r = priceCart({ ...base, now: monday, pickupAt: monday, lines: [{ itemId: "burger", optionIds: ["reg"], quantity: 1 }] });
    expect(r.lines[0].unitPriceCents).toBe(1200);
  });

  it("explains invalid selections in plain words", () => {
    const r = priceCart({ ...base, lines: [
      { itemId: "burger", optionIds: [], quantity: 1 },
      { itemId: "burger", optionIds: ["reg", "egg"], quantity: 1 },
      { itemId: "gone", optionIds: [], quantity: 1 },
      { itemId: "lemonade", optionIds: [], quantity: 0 },
    ] });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.map((e) => e.message)).toEqual([
      "Choose an option for Size on Smash Burger.",
      "A choice on Smash Burger is sold out. Please pick another.",
      "An item in your bag is no longer on the menu.",
      "Quantity for Lemonade must be 1–50.",
    ]);
  });

  it("blocks items outside their category window at pickup time", () => {
    const breakfast = { ...lemonade, id: "pancakes", name: "Pancakes", categoryWindow: { weekdays: [0, 1, 2, 3, 4, 5, 6], start: "08:00", end: "11:00" } };
    const r = priceCart({ ...base, items: new Map([["pancakes", breakfast]]), lines: [{ itemId: "pancakes", optionIds: [], quantity: 1 }] });
    expect(r.ok).toBe(false);
  });

  it("rejects an empty bag and excessive tips", () => {
    expect(priceCart({ ...base, lines: [] }).ok).toBe(false);
    const r = priceCart({ ...base, tip: { kind: "amount", cents: 5000 }, lines: [{ itemId: "lemonade", optionIds: [], quantity: 1 }] });
    expect(r.ok).toBe(false);
  });
});

// Seed hours: closed Monday; Tue-Thu 11-22; Fri-Sat 11-23; Sun 10-21, plus a late-night Sat row for the overnight test.
const hours: HoursRow[] = [
  { weekday: 0, opensAt: "10:00", closesAt: "21:00" },
  ...[2, 3, 4].map((weekday) => ({ weekday, opensAt: "11:00", closesAt: "22:00" })),
  { weekday: 5, opensAt: "11:00", closesAt: "23:00" },
  { weekday: 6, opensAt: "22:00", closesAt: "02:00" },
];
const none = new Set<string>();

describe("hours", () => {
  it("knows open, closed and closure days", () => {
    expect(isOpenAt(hours, none, TUE_4PM, TZ)).toBe(true);
    expect(isOpenAt(hours, none, new Date("2026-12-14T22:00:00Z"), TZ)).toBe(false); // Monday
    expect(isOpenAt(hours, new Set(["2026-12-15"]), TUE_4PM, TZ)).toBe(false);
  });

  it("assigns the after-midnight tail to the day it opened", () => {
    const sunOneAm = new Date("2026-12-20T07:00:00Z"); // Sun 01:00 Chicago, Saturday's late shift
    expect(isOpenAt(hours, none, sunOneAm, TZ)).toBe(true);
    expect(isOpenAt(hours, new Set(["2026-12-19"]), sunOneAm, TZ)).toBe(false);
    expect(isOpenAt(hours, new Set(["2026-12-20"]), sunOneAm, TZ)).toBe(true);
  });

  it("offers aligned slots after the lead time and stops at closing", () => {
    const now = new Date("2026-12-16T03:20:00Z"); // Tue 21:20 Chicago, closes 22:00
    const slots = pickupSlots({ hours, closures: none, now, timeZone: TZ, leadMinutes: 20, intervalMinutes: 15, horizonHours: 1 });
    expect(slots.map((s) => s.toISOString())).toEqual(["2026-12-16T03:45:00.000Z"]);
    expect(asapAvailable({ hours, closures: none, now, timeZone: TZ, leadMinutes: 20 })).toBe(true);
    expect(asapAvailable({ hours, closures: none, now, timeZone: TZ, leadMinutes: 45 })).toBe(false);
  });

  it("validates a submitted pickup time against the offered slots", () => {
    const o = { hours, closures: none, now: TUE_4PM, timeZone: TZ, leadMinutes: 20, intervalMinutes: 15, horizonHours: 24 };
    expect(isValidPickupTime(o, new Date("2026-12-15T22:30:00Z"))).toBe(true);
    expect(isValidPickupTime(o, new Date("2026-12-15T22:31:00Z"))).toBe(false); // not on the grid
    expect(isValidPickupTime(o, new Date("2026-12-15T22:00:00Z"))).toBe(false); // inside lead time, even with grace
  });

  it("summarizes the week Monday-first", () => {
    const w = weeklyHours(hours);
    expect(w[0]).toEqual({ day: "Monday", weekday: 1, ranges: [] });
    expect(w[6].ranges).toEqual(["10:00 AM – 9:00 PM"]);
  });
});
