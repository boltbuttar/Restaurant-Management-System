/**
 * Opening hours, closures and pickup times. Pure functions over the
 * restaurant's IANA time zone (DST handled by Intl).
 */
import { formatTime12h, isWindowActive, localClock, perZone, timeToMinutes } from "./schedule";

export type HoursRow = { weekday: number; opensAt: string; closesAt: string };

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const dateFormat = perZone((timeZone) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }));
const timeFormat = perZone((timeZone) => new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }));

/** "2026-12-25" for the local calendar date of `at` in `timeZone`. */
export function localDateKey(at: Date, timeZone: string): string {
  return dateFormat(timeZone).format(at);
}

/**
 * Open at `at`? A row whose close time is at or before its open time runs past
 * midnight; that late part belongs to the day it opened (so a closure on the
 * 24th also closes the 24th's late-night shift).
 */
export function isOpenAt(hours: readonly HoursRow[], closures: ReadonlySet<string>, at: Date, timeZone: string): boolean {
  const { minutes } = localClock(at, timeZone);
  for (const row of hours) {
    if (!isWindowActive({ weekdays: [row.weekday], start: row.opensAt, end: row.closesAt }, at, timeZone)) continue;
    const overnightTail = timeToMinutes(row.closesAt) <= timeToMinutes(row.opensAt) && minutes < timeToMinutes(row.closesAt);
    const openedOn = localDateKey(overnightTail ? new Date(at.getTime() - 24 * 3_600_000) : at, timeZone);
    if (!closures.has(openedOn)) return true;
  }
  return false;
}

export type PickupOptions = {
  hours: readonly HoursRow[];
  closures: ReadonlySet<string>;
  now: Date;
  timeZone: string;
  /** Kitchen time before the earliest pickup. */
  leadMinutes: number;
  intervalMinutes: number;
  /** How far ahead guests may schedule. */
  horizonHours: number;
};

/** ASAP is offered only if open now and still open when the food is ready. */
export function asapAvailable(o: Pick<PickupOptions, "hours" | "closures" | "now" | "timeZone" | "leadMinutes">): boolean {
  const ready = new Date(o.now.getTime() + o.leadMinutes * 60_000);
  return isOpenAt(o.hours, o.closures, o.now, o.timeZone) && isOpenAt(o.hours, o.closures, ready, o.timeZone);
}

/**
 * Scheduled pickup slots: every `intervalMinutes` on the clock (US offsets
 * are whole hours, so UTC-aligned steps are local-aligned too), from
 * now + lead until the horizon, while open.
 */
export function pickupSlots(o: PickupOptions): Date[] {
  const step = o.intervalMinutes * 60_000;
  const earliest = o.now.getTime() + o.leadMinutes * 60_000;
  const end = o.now.getTime() + o.horizonHours * 3_600_000;
  const slots: Date[] = [];
  for (let t = Math.ceil(earliest / step) * step; t <= end; t += step) {
    const at = new Date(t);
    if (isOpenAt(o.hours, o.closures, at, o.timeZone)) slots.push(at);
  }
  return slots;
}

/** Is `pickupAt` one of the slots we'd offer right now (with a little grace)? */
export function isValidPickupTime(o: PickupOptions, pickupAt: Date, graceMinutes = 5): boolean {
  if (pickupAt.getTime() % (o.intervalMinutes * 60_000) !== 0) return false;
  const relaxed = { ...o, now: new Date(o.now.getTime() - graceMinutes * 60_000) };
  return pickupSlots(relaxed).some((s) => s.getTime() === pickupAt.getTime());
}

/** Monday-first weekly summary for the footer and the hours table. */
export function weeklyHours(hours: readonly HoursRow[]): { day: string; weekday: number; ranges: string[] }[] {
  return [1, 2, 3, 4, 5, 6, 0].map((weekday) => ({
    day: DAY_NAMES[weekday],
    weekday,
    ranges: hours
      .filter((h) => h.weekday === weekday)
      .sort((a, b) => a.opensAt.localeCompare(b.opensAt))
      .map((h) => `${formatTime12h(h.opensAt)} – ${formatTime12h(h.closesAt)}`),
  }));
}

/** schema.org openingHoursSpecification entries. */
export function openingHoursSpecification(hours: readonly HoursRow[]) {
  return hours.map((h) => ({
    "@type": "OpeningHoursSpecification",
    dayOfWeek: `https://schema.org/${DAY_NAMES[h.weekday]}`,
    opens: h.opensAt.slice(0, 5),
    closes: h.closesAt.slice(0, 5),
  }));
}

/** "3:45 PM" in the restaurant's zone. */
export function formatClock(at: Date, timeZone: string): string {
  return timeFormat(timeZone).format(at);
}

/** "Today 3:45 PM" / "Tomorrow 11:00 AM" / "Sat 11:00 AM". */
export function formatSlot(at: Date, now: Date, timeZone: string): string {
  const day = localDateKey(at, timeZone);
  const today = localDateKey(now, timeZone);
  const tomorrow = localDateKey(new Date(now.getTime() + 24 * 3_600_000), timeZone);
  const prefix = day === today ? "Today" : day === tomorrow ? "Tomorrow" :
    new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(at);
  return `${prefix} ${formatClock(at, timeZone)}`;
}
