import { describe, expect, it } from "vitest";
import { estimateWait, waitText, type WaitLoad } from "@/domain/waitlist";
import { tableOrderSchema, waitlistSchema } from "@/lib/validation/dine-in";

const now = new Date("2026-12-15T18:00:00Z");
const at = (min: number) => new Date(now.getTime() + min * 60_000).toISOString();
const turns = { "2": 60, "4": 90 };
const table = (max: number, free: number, booked: [number, number][] = []): WaitLoad["tables"][number] => ({
  max, free_at: at(free), booked: booked.map(([from, to]) => ({ from: at(from), to: at(to) })),
});
const wait = (tables: WaitLoad["tables"], party: number, ahead: number[] = []) => estimateWait({ tables, ahead }, party, now, turns);

describe("wait estimate", () => {
  it("is zero when a fitting table is free, also one that should have been free by now", () => {
    expect(wait([table(2, 0)], 2)).toBe(0);
    expect(wait([table(2, -25)], 2)).toBe(0);
  });
  it("takes the first table that fits, rounded up to 5 minutes", () => {
    expect(wait([table(2, 5), table(4, 22)], 3)).toBe(25);
    expect(wait([table(2, 5), table(4, 22)], 2)).toBe(5);
  });
  it("seats everyone ahead first", () => {
    expect(wait([table(2, 10)], 2, [2])).toBe(70);
    expect(wait([table(2, 10), table(2, 30)], 2, [2])).toBe(30);
    // A bigger party ahead that can't use this table doesn't slow anyone down.
    expect(wait([table(2, 10)], 2, [4])).toBe(10);
  });
  it("works around reservations", () => {
    expect(wait([table(2, 10, [[20, 80]])], 2)).toBe(80);
    expect(wait([table(2, 10, [[50, 110]])], 2)).toBe(10); // a slightly shorter visit is fine
  });
  it("gives up when no table is big enough", () => {
    expect(wait([table(2, 0)], 6)).toBeNull();
    expect(wait([], 2)).toBeNull();
  });
  it("reads naturally", () => {
    expect([null, 0, 25, 60, 75].map(waitText)).toEqual(["Ask our team", "No wait", "About 25 min", "About 1 hr", "About 1 hr 15 min"]);
  });
});

describe("dine-in input", () => {
  it("normalizes waitlist phones and allows leaving them out", () => {
    const base = { name: "Ada", party: "2", email: "" };
    expect(waitlistSchema.parse({ ...base, phone: "(512) 555-0142" })).toMatchObject({ phone: "+15125550142", party: 2 });
    expect(waitlistSchema.parse({ ...base, phone: "" }).phone).toBeNull();
    expect(waitlistSchema.safeParse({ ...base, phone: "123" }).success).toBe(false);
  });
  it("only accepts the three known order sources", () => {
    const base = { lines: [{ itemId: "00000000-0000-4000-8000-000000000301", optionIds: [], quantity: 1 }], tip: { kind: "none" }, paymentMethod: "counter", expectedTotalCents: 100 };
    expect(tableOrderSchema.safeParse({ ...base, source: { kind: "table", qr: "a".repeat(32) } }).success).toBe(true);
    expect(tableOrderSchema.safeParse({ ...base, source: { kind: "table", qr: "../admin" } }).success).toBe(false);
    expect(tableOrderSchema.safeParse({ ...base, source: { kind: "staff" } }).success).toBe(false);
  });
});
