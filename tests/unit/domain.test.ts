import { describe, expect, it } from "vitest";
import { exportMenuCsv, neutralizeCell, parseMenuCsv, type ExportItem } from "@/domain/menu-csv";
import { centsToDecimalString, formatCents, parseDollarsToCents } from "@/domain/money";
import { basePriceAt, unitPriceCents, validateSelection, type PricedItem } from "@/domain/pricing";
import { describeWindow, isWindowActive, localClock } from "@/domain/schedule";
import { slugify } from "@/domain/slug";

const TZ = "America/Chicago";
/** Build a Date for a wall-clock time in Chicago. Dec 2026 = CST (UTC-6). */
const chicago = (iso: string) => new Date(`${iso}-06:00`);

describe("money", () => {
  it("formats cents as USD", () => {
    expect(formatCents(1499)).toBe("$14.99");
    expect(formatCents(0)).toBe("$0.00");
    expect(formatCents(123456)).toBe("$1,234.56");
  });

  it("parses dollars strictly", () => {
    expect(parseDollarsToCents("14.99")).toBe(1499);
    expect(parseDollarsToCents("$1,299")).toBe(129900);
    expect(parseDollarsToCents("7.5")).toBe(750);
    expect(parseDollarsToCents(" 3 ")).toBe(300);
    expect(parseDollarsToCents("14.999")).toBeNull();
    expect(parseDollarsToCents("abc")).toBeNull();
    expect(parseDollarsToCents("")).toBeNull();
    expect(parseDollarsToCents("1e3")).toBeNull();
  });

  it("round-trips cents to decimal strings", () => {
    for (const c of [0, 5, 99, 100, 1499, 100000]) expect(parseDollarsToCents(centsToDecimalString(c))).toBe(c);
  });
});

describe("slugify", () => {
  it("handles ampersands, accents and punctuation", () => {
    expect(slugify("Mac & Cheese (Large)")).toBe("mac-and-cheese-large");
    expect(slugify("Crème Brûlée")).toBe("creme-brulee");
    expect(slugify("  --Hot!!  Wings-- ")).toBe("hot-wings");
  });
});

describe("schedule windows", () => {
  const happyHour = { weekdays: [2, 3, 4, 5], start: "15:00", end: "18:00" }; // Tue-Fri 3-6pm

  it("reads the local clock in the restaurant's time zone", () => {
    // 2026-12-15 is a Tuesday
    expect(localClock(chicago("2026-12-15T15:30:00"), TZ)).toEqual({ weekday: 2, minutes: 930 });
  });

  it("is active inside the window, start inclusive, end exclusive", () => {
    expect(isWindowActive(happyHour, chicago("2026-12-15T15:00:00"), TZ)).toBe(true);
    expect(isWindowActive(happyHour, chicago("2026-12-15T17:59:00"), TZ)).toBe(true);
    expect(isWindowActive(happyHour, chicago("2026-12-15T18:00:00"), TZ)).toBe(false);
    expect(isWindowActive(happyHour, chicago("2026-12-15T14:59:00"), TZ)).toBe(false);
  });

  it("respects weekdays", () => {
    // 2026-12-14 is a Monday
    expect(isWindowActive(happyHour, chicago("2026-12-14T16:00:00"), TZ)).toBe(false);
  });

  it("handles windows that cross midnight", () => {
    const lateNight = { weekdays: [5], start: "22:00", end: "02:00" }; // Friday night
    expect(isWindowActive(lateNight, chicago("2026-12-18T23:00:00"), TZ)).toBe(true); // Fri 11pm
    expect(isWindowActive(lateNight, chicago("2026-12-19T01:30:00"), TZ)).toBe(true); // Sat 1:30am
    expect(isWindowActive(lateNight, chicago("2026-12-19T23:00:00"), TZ)).toBe(false); // Sat 11pm
  });

  it("follows DST (Chicago, summer = CDT)", () => {
    // 2026-07-07 is a Tuesday; 15:30 CDT = 20:30 UTC
    expect(isWindowActive(happyHour, new Date("2026-07-07T20:30:00Z"), TZ)).toBe(true);
  });

  it("describes windows in US format", () => {
    expect(describeWindow(happyHour)).toBe("Tue–Fri, 3:00 PM–6:00 PM");
    expect(describeWindow({ weekdays: [0, 6], start: "10:00", end: "12:30" })).toBe("Sun, Sat, 10:00 AM–12:30 PM");
  });
});

describe("pricing", () => {
  const burger: PricedItem = {
    priceCents: 1499,
    isAvailable: true,
    modifierGroups: [
      {
        id: "addons",
        name: "Add-ons",
        minSelect: 0,
        maxSelect: 2,
        options: [
          { id: "bacon", name: "Bacon", priceDeltaCents: 249, isAvailable: true },
          { id: "cheese", name: "Cheese", priceDeltaCents: 149, isAvailable: true },
          { id: "egg", name: "Egg", priceDeltaCents: 199, isAvailable: false },
        ],
      },
      {
        id: "side",
        name: "Side",
        minSelect: 1,
        maxSelect: 1,
        options: [
          { id: "fries", name: "Fries", priceDeltaCents: 0, isAvailable: true },
          { id: "mac", name: "Mac", priceDeltaCents: 200, isAvailable: true },
        ],
      },
    ],
    schedulePrices: [
      { scheduleId: "hh", isActive: true, weekdays: [2], start: "15:00", end: "18:00", priceCents: 999 },
    ],
  };
  const tuesdayLunch = chicago("2026-12-15T12:00:00");
  const tuesdayHappyHour = chicago("2026-12-15T16:00:00");

  it("adds modifier deltas to the base price", () => {
    expect(unitPriceCents(burger, ["bacon", "cheese", "mac"], tuesdayLunch, TZ)).toBe(1499 + 249 + 149 + 200);
  });

  it("applies an active schedule price", () => {
    expect(basePriceAt(burger, tuesdayHappyHour, TZ)).toEqual({ priceCents: 999, scheduleId: "hh" });
    expect(unitPriceCents(burger, ["fries"], tuesdayHappyHour, TZ)).toBe(999);
  });

  it("ignores inactive schedules and never raises the price", () => {
    const inactive = { ...burger, schedulePrices: [{ ...burger.schedulePrices[0], isActive: false }] };
    expect(basePriceAt(inactive, tuesdayHappyHour, TZ).priceCents).toBe(1499);
    const pricier = { ...burger, schedulePrices: [{ ...burger.schedulePrices[0], priceCents: 2000 }] };
    expect(basePriceAt(pricier, tuesdayHappyHour, TZ).priceCents).toBe(1499);
  });

  it("enforces min/max, availability, duplicates and unknown options", () => {
    const codes = (sel: string[]) => validateSelection(burger, sel).map((e) => e.code);
    expect(codes([])).toEqual(["too_few"]); // side required
    expect(codes(["fries", "mac"])).toEqual(["too_many"]);
    expect(codes(["fries", "egg"])).toEqual(["option_unavailable"]);
    expect(codes(["fries", "bacon", "bacon"])).toEqual(["duplicate_option"]);
    expect(codes(["fries", "nope"])).toEqual(["unknown_option"]);
    expect(codes(["fries", "bacon", "cheese"])).toEqual([]);
    expect(validateSelection({ ...burger, isAvailable: false }, ["fries"]).map((e) => e.code)).toEqual([
      "item_unavailable",
    ]);
    expect(() => unitPriceCents(burger, [], tuesdayLunch, TZ)).toThrow(/too_few/);
  });
});

describe("menu CSV", () => {
  const items: ExportItem[] = [
    {
      category: "Sides",
      name: "Hand-cut Fries",
      slug: "hand-cut-fries",
      description: "Sea salt, rosemary.",
      priceCents: 499,
      isAvailable: true,
      allergens: [],
      dietaryTags: ["vegan", "gluten_free"],
      calories: 420,
      taxExempt: false,
      prepStation: "fryer",
      sort: 10,
    },
    {
      category: "Drinks",
      name: "=HYPERLINK(\"http://evil\")",
      slug: "evil",
      description: "+cmd",
      priceCents: 100,
      isAvailable: false,
      allergens: ["milk"],
      dietaryTags: [],
      calories: null,
      taxExempt: true,
      prepStation: "bar",
      sort: 20,
    },
  ];

  it("neutralizes formula cells", () => {
    expect(neutralizeCell("=1+1")).toBe("'=1+1");
    expect(neutralizeCell("@SUM")).toBe("'@SUM");
    expect(neutralizeCell("Fries")).toBe("Fries");
  });

  it("round-trips export -> import losslessly", () => {
    const csv = exportMenuCsv(items);
    expect(csv).toContain("'=HYPERLINK");
    const preview = parseMenuCsv(csv, { itemSlugs: ["hand-cut-fries"], categoryNames: ["sides"] });
    expect(preview.errors).toEqual([]);
    expect(preview.creates).toBe(1);
    expect(preview.updates).toBe(1);
    expect(preview.newCategories).toEqual(["Drinks"]);
    expect(preview.rows[1]).toMatchObject({
      name: '=HYPERLINK("http://evil")',
      description: "+cmd",
      price_cents: 100,
      is_available: false,
      tax_exempt: true,
      allergens: ["milk"],
      calories: null,
    });
    expect(preview.rows[0]).toMatchObject({ dietary_tags: ["vegan", "gluten_free"], calories: 420, sort: 10 });
  });

  it("reports every bad row with its spreadsheet line number", () => {
    const csv = [
      "category,name,price,allergens,available",
      "Sides,Fries,4.99,,yes",
      "Sides,,4.99,,yes",
      "Sides,Salad,abc,,yes",
      "Sides,Soup,5,gluten,maybe",
      "Sides,Fries,5.99,,yes",
    ].join("\n");
    const { errors, rows } = parseMenuCsv(csv, { itemSlugs: [], categoryNames: [] });
    expect(rows).toHaveLength(1);
    expect(errors.map((e) => e.line)).toEqual([3, 4, 5, 5, 6]);
    expect(errors.find((e) => e.line === 6)?.message).toMatch(/also used on line 2/);
  });

  it("generates slugs, accepts friendly tag spellings, strips BOM", () => {
    const csv = "﻿Category,Name,Price,Dietary_Tags\nBowls,Mac & Cheese Bowl,$12,Gluten-Free|vegan";
    const { rows, errors } = parseMenuCsv(csv, { itemSlugs: [], categoryNames: [] });
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ slug: "mac-and-cheese-bowl", price_cents: 1200, dietary_tags: ["gluten_free", "vegan"] });
  });

  it("rejects missing and unknown columns", () => {
    const { errors } = parseMenuCsv("name,cost\nFries,4", { itemSlugs: [], categoryNames: [] });
    expect(errors.map((e) => e.message)).toEqual([
      'missing required column "category"',
      'missing required column "price"',
      "unknown column(s): cost",
    ]);
  });
});
