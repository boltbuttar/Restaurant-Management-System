/**
 * Reservation availability. Pure functions: opening hours + booking rules +
 * what's already booked in, bookable times out. The database re-checks
 * everything under a lock when the guest confirms, so this only has to be
 * right for display.
 */
import { isOpenAt, localDateKey, type HoursRow } from "./hours";
import { localClock } from "./schedule";

export type ReservationRules = {
  enabled: boolean;
  /** Shortest notice for an online booking. */
  leadMinutes: number;
  /** How many days ahead guests may book. */
  horizonDays: number;
  slotMinutes: number;
  /** Larger parties are held as a request until staff approve. */
  autoConfirmMaxParty: number;
  /** Guests arriving in one slot, so the kitchen isn't swamped. 0 = no limit. */
  maxCoversPerSlot: number;
  /** The last seating is this long before closing. */
  lastSeatingMinutes: number;
  /** Minutes a party keeps the table: {"2": 90, "4": 105, "6": 120}. */
  turnTimes: Record<string, number>;
};

const MIN = 60_000;

/** Read and clamp the settings JSON; anything odd falls back to a safe default. */
export function readReservationRules(settings: unknown): ReservationRules {
  const s = (settings && typeof settings === "object" ? settings : {}) as Record<string, unknown>;
  const r = (s.reservations && typeof s.reservations === "object" ? s.reservations : {}) as Record<string, unknown>;
  const num = (v: unknown, d: number, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d;
  const turns = (s.turnTimes && typeof s.turnTimes === "object" ? s.turnTimes : {}) as Record<string, unknown>;
  return {
    enabled: r.enabled === true,
    leadMinutes: num(r.leadMinutes, 60, 0, 10_080),
    horizonDays: num(r.horizonDays, 60, 1, 365),
    slotMinutes: [15, 30, 60].includes(r.slotMinutes as number) ? (r.slotMinutes as number) : 15,
    autoConfirmMaxParty: num(r.autoConfirmMaxParty, 6, 0, 60),
    maxCoversPerSlot: num(r.maxCoversPerSlot, 0, 0, 1000),
    lastSeatingMinutes: num(r.lastSeatingMinutes, 60, 0, 240),
    turnTimes: Object.fromEntries(Object.entries(turns).filter(([k, v]) => /^\d{1,2}$/.test(k) && typeof v === "number")) as Record<string, number>,
  };
}

/** Mirrors app.turn_minutes() in the database. */
export function turnMinutes(turnTimes: Record<string, number>, party: number): number {
  const sizes = Object.keys(turnTimes).map(Number).sort((a, b) => a - b);
  const size = sizes.find((s) => s >= party) ?? sizes.at(-1);
  return Math.max(30, Math.min(480, size === undefined ? 90 : turnTimes[size]));
}

/** The instant a wall clock in `timeZone` shows this date and time (DST-safe). */
export function zonedTime(dateKey: string, minutes: number, timeZone: string): Date {
  const wall = Date.parse(`${dateKey}T00:00:00Z`) + minutes * MIN;
  let t = wall;
  // Correct by how far the local clock is off; twice, for days when it changes.
  for (let i = 0; i < 2; i++) {
    const at = new Date(t);
    const local = Date.parse(`${localDateKey(at, timeZone)}T00:00:00Z`) + localClock(at, timeZone).minutes * MIN;
    t += wall - local;
  }
  return new Date(t);
}

/** "2026-12-25" + 1 -> "2026-12-26" (calendar arithmetic, no time zone). */
export function addDays(dateKey: string, days: number): string {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export type Opening = { hours: readonly HoursRow[]; closures: ReadonlySet<string>; timeZone: string };

/** Every seating time on a local date, ignoring bookings and notice. */
export function seatingTimes(o: Opening, rules: ReservationRules, dateKey: string): Date[] {
  const step = rules.slotMinutes * MIN;
  const from = zonedTime(dateKey, 0, o.timeZone).getTime();
  const open = (t: number) => isOpenAt(o.hours, o.closures, new Date(t), o.timeZone);
  const times: Date[] = [];
  for (let t = Math.ceil(from / step) * step; localDateKey(new Date(t), o.timeZone) === dateKey; t += step) {
    // Open now and without a break until the last-seating margin has passed.
    let ok = open(t);
    for (let m = rules.slotMinutes; ok && m < rules.lastSeatingMinutes; m += rules.slotMinutes) ok = open(t + m * MIN);
    if (ok && rules.lastSeatingMinutes > 0) ok = open(t + rules.lastSeatingMinutes * MIN - MIN);
    if (ok) times.push(new Date(t));
  }
  return times;
}

/** What get_booking_load() returns. */
export type BookingLoad = {
  tables: { id: string; min: number; max: number }[];
  busy: { table: string; from: string; to: string }[];
  arrivals: { at: string; covers: number }[];
};

/** A bookable table with its place on the floor (24 x 16 cells). */
export type FloorTable = BookingLoad["tables"][number] & { label: string; area: string; shape: "square" | "round"; x: number; y: number; w: number; h: number };
export type FloorLoad = Omit<BookingLoad, "tables"> & { tables: FloorTable[] };

/** Why a table can or can't be chosen: free, booked then, or the wrong size. */
export type TableState = "free" | "taken" | "small" | "large";
export type TableChoice = FloorTable & { state: TableState };

/** Every table on the floor, with its state for one party at one time. */
export function tableChoices(load: FloorLoad, party: number, at: Date, turnTimes: Record<string, number>): TableChoice[] {
  const from = at.getTime();
  const to = from + turnMinutes(turnTimes, party) * MIN;
  const taken = new Set(load.busy.filter((b) => Date.parse(b.from) < to && Date.parse(b.to) > from).map((b) => b.table));
  return load.tables.map((t) => ({ ...t, state: party > t.max ? "small" : party < t.min ? "large" : taken.has(t.id) ? "taken" : "free" }));
}

export type Slot = { at: string; available: boolean };

/** Bookable times for a party on a date. Past and short-notice times are left out; full ones are kept, marked unavailable. */
export function availableSlots(
  o: Opening & { now: Date; load: BookingLoad; party: number; dateKey: string; graceMinutes?: number },
  rules: ReservationRules,
): Slot[] {
  const today = localDateKey(o.now, o.timeZone);
  if (!rules.enabled || o.dateKey < today || o.dateKey > addDays(today, rules.horizonDays)) return [];
  const earliest = o.now.getTime() + (rules.leadMinutes - (o.graceMinutes ?? 0)) * MIN;
  const turn = turnMinutes(rules.turnTimes, o.party) * MIN;
  const fits = o.load.tables.filter((t) => o.party >= t.min && o.party <= t.max).map((t) => t.id);
  const busy = o.load.busy.map((b) => ({ table: b.table, from: Date.parse(b.from), to: Date.parse(b.to) }));
  const covers = new Map(o.load.arrivals.map((a) => [Date.parse(a.at), a.covers]));

  return seatingTimes(o, rules, o.dateKey)
    .filter((d) => d.getTime() >= earliest)
    .map((d) => {
      const t = d.getTime();
      const paced = rules.maxCoversPerSlot === 0 || (covers.get(t) ?? 0) + o.party <= rules.maxCoversPerSlot;
      const free = fits.some((id) => !busy.some((b) => b.table === id && b.from < t + turn && b.to > t));
      return { at: d.toISOString(), available: paced && free };
    });
}

/** Largest party that fits one table; bigger groups are asked to call. */
export const maxOnlineParty = (load: BookingLoad) => Math.max(0, ...load.tables.map((t) => t.max));

/** "Friday, December 18" */
export function formatDay(at: Date, timeZone: string, style: "long" | "short" = "long"): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: style, month: style, day: "numeric" }).format(at);
}

/** "2 guests" */
export const guests = (n: number) => `${n} ${n === 1 ? "guest" : "guests"}`;
