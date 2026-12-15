import { describe, expect, it } from "vitest";
import { addDays, availableSlots, tableChoices, maxOnlineParty, readReservationRules, seatingTimes, turnMinutes, zonedTime, type BookingLoad } from "@/domain/availability";
import { canMove, floorState, type FloorBooking } from "@/domain/reservation-state";

const tz = "America/Chicago";
const hours = [{ weekday: 2, opensAt: "11:00", closesAt: "22:00" }, { weekday: 0, opensAt: "00:00", closesAt: "23:59" }];
const open = { hours, closures: new Set<string>(), timeZone: tz };
const rules = readReservationRules({
  turnTimes: { "2": 90, "4": 105, "6": 120 },
  reservations: { enabled: true, leadMinutes: 60, horizonDays: 60, slotMinutes: 15, maxCoversPerSlot: 10, lastSeatingMinutes: 60 },
});
const TUE = "2026-12-15";
const at = (h: number, m = 0) => zonedTime(TUE, h * 60 + m, tz).toISOString();
const load = (o: Partial<BookingLoad> = {}): BookingLoad => ({ tables: [{ id: "a", min: 1, max: 2 }, { id: "b", min: 2, max: 4 }], busy: [], arrivals: [], ...o });
const slots = (party: number, l = load(), now = zonedTime(TUE, 0, tz), dateKey = TUE) => availableSlots({ ...open, now, load: l, party, dateKey }, rules);
const free = (s: ReturnType<typeof slots>, iso: string) => s.find((x) => x.at === iso)?.available;

describe("rules", () => {
  it("is off unless switched on, and clamps nonsense", () => {
    expect(readReservationRules(null).enabled).toBe(false);
    expect(readReservationRules({ reservations: { enabled: true, horizonDays: 9999, slotMinutes: 7 } })).toMatchObject({ horizonDays: 365, slotMinutes: 15 });
  });
  it("picks the turn time by party size", () => {
    expect([1, 2, 3, 5, 9].map((n) => turnMinutes(rules.turnTimes, n))).toEqual([90, 90, 105, 120, 120]);
    expect(turnMinutes({}, 4)).toBe(90);
  });
});

describe("local time", () => {
  it("converts wall clocks on both sides of a DST change", () => {
    expect(zonedTime("2026-03-07", 18 * 60, tz).toISOString()).toBe("2026-03-08T00:00:00.000Z"); // CST
    expect(zonedTime("2026-03-08", 18 * 60, tz).toISOString()).toBe("2026-03-08T23:00:00.000Z"); // CDT
    expect(zonedTime("2026-11-01", 0, tz).toISOString()).toBe("2026-11-01T05:00:00.000Z");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("lists each time once on the 23- and 25-hour days", () => {
    for (const day of ["2026-03-08", "2026-11-01"]) {
      const t = seatingTimes(open, rules, day).map((d) => d.getTime());
      expect(new Set(t).size).toBe(t.length);
      expect(t.every((x, i) => i === 0 || x > t[i - 1])).toBe(true);
    }
  });
});

describe("slots", () => {
  it("runs from opening to the last seating", () => {
    const s = slots(2);
    expect(s[0].at).toBe(at(11));
    expect(s.at(-1)!.at).toBe(at(21));
  });
  it("is empty on closed days, closures, past dates and beyond the horizon", () => {
    expect(slots(2, load(), undefined, "2026-12-14")).toEqual([]);
    expect(slots(2, load(), undefined, "2026-12-16")).toEqual([]); // no hours that day
    expect(slots(2, load(), undefined, "2027-03-02")).toEqual([]);
    expect(seatingTimes({ ...open, closures: new Set([TUE]) }, rules, TUE)).toEqual([]);
  });
  it("respects the notice period", () => {
    expect(slots(2, load(), zonedTime(TUE, 17 * 60 + 5, tz))[0].at).toBe(at(18, 15));
  });
  it("blocks overlaps but allows back-to-back bookings", () => {
    const l = load({ busy: [{ table: "b", from: at(18), to: at(19, 45) }] });
    const s = slots(4, l);
    expect(free(s, at(16, 15))).toBe(true); // leaves at 18:00
    expect(free(s, at(16, 30))).toBe(false);
    expect(free(s, at(19, 30))).toBe(false);
    expect(free(s, at(19, 45))).toBe(true);
    expect(free(slots(2, l), at(18))).toBe(true); // the two-top is free
  });
  it("paces arrivals and knows the largest party", () => {
    const l = load({ arrivals: [{ at: at(18), covers: 9 }] });
    expect(free(slots(2, l), at(18))).toBe(false);
    expect(free(slots(1, l), at(18))).toBe(true);
    expect(slots(5).every((s) => !s.available)).toBe(true);
    expect(maxOnlineParty(l)).toBe(4);
    expect(maxOnlineParty(load({ tables: [] }))).toBe(0);
  });
});

describe("states", () => {
  const b = (o: Partial<FloorBooking>): FloorBooking => ({ id: "1", status: "confirmed", source: "web", bill: { orders: 0, total_cents: 0, due_cents: 0, cooking: 0, ready: 0 }, guest_name: "A", party_size: 2, starts_at: at(18), ends_at: at(19, 30), seated_at: null, notes: null, staff_notes: null, ...o });
  it("derives Reserved from the next booking", () => {
    const t = { status: "available" as const, bookings: [b({})] };
    expect(floorState(t, new Date(at(16))).state).toBe("available");
    expect(floorState(t, new Date(at(17))).state).toBe("reserved");
    expect(floorState({ ...t, status: "needs_cleaning" }, new Date(at(17))).state).toBe("needs_cleaning");
    const seated = floorState({ status: "occupied", bookings: [b({ status: "seated" }), b({ id: "2" })] }, new Date(at(18)));
    expect([seated.state, seated.current?.id, seated.next?.id]).toEqual(["occupied", "1", "2"]);
  });
  it("mirrors the allowed moves", () => {
    expect(canMove("pending", "seated")).toBe(false);
    expect(canMove("seated", "confirmed")).toBe(true);
    expect(canMove("cancelled", "confirmed")).toBe(false);
  });
});

describe("tableChoices", () => {
  const spot = { area: "Main room", shape: "round" as const, x: 0, y: 0, w: 3, h: 3 };
  const tables = [{ id: "a", min: 1, max: 2, label: "1", ...spot }, { id: "b", min: 2, max: 4, label: "2", ...spot }, { id: "c", min: 6, max: 10, label: "3", ...spot }];
  const states = (party: number, start: string, busy: BookingLoad["busy"] = []) =>
    tableChoices({ tables, busy, arrivals: [] }, party, new Date(start), { "2": 90, "4": 105 }).map((t) => t.state);

  it("marks tables that are too small, too large or booked", () => {
    const busy = [{ table: "b", from: "2026-12-15T20:00:00Z", to: "2026-12-15T21:30:00Z" }];
    expect(states(2, "2026-12-15T18:30:00Z", busy)).toEqual(["free", "free", "large"]); // leaves just in time
    expect(states(2, "2026-12-15T18:45:00Z", busy)).toEqual(["free", "taken", "large"]);
    expect(states(4, "2026-12-15T21:30:00Z", busy)).toEqual(["small", "free", "large"]);
  });
});
