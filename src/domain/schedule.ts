/**
 * Time-based menus (happy hour, breakfast windows). Pure functions: the caller
 * passes "now" and the restaurant's IANA time zone, so tests are deterministic
 * and DST is handled by Intl, not by hand.
 */

export type DailyWindow = {
  /** 0 = Sunday ... 6 = Saturday */
  weekdays: readonly number[];
  /** "HH:MM" or "HH:MM:SS" (Postgres `time` text form) */
  start: string;
  end: string;
};

/**
 * Creating an Intl.DateTimeFormat costs about a hundred times more than using
 * one, and availability checks need thousands of conversions, so keep one per zone.
 */
export function perZone(make: (timeZone: string) => Intl.DateTimeFormat): (timeZone: string) => Intl.DateTimeFormat {
  const cache = new Map<string, Intl.DateTimeFormat>();
  return (timeZone) => {
    let f = cache.get(timeZone);
    if (!f) cache.set(timeZone, (f = make(timeZone)));
    return f;
  };
}

const clockFormat = perZone((timeZone) =>
  new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }));

/** Local weekday (0-6) and minutes since midnight at `at` in `timeZone`. */
export function localClock(at: Date, timeZone: string): { weekday: number; minutes: number } {
  const parts = clockFormat(timeZone).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { weekday, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Is the window active at `at`? Windows that end at or before they start run
 * past midnight (e.g. late night 22:00-02:00): the part after midnight
 * belongs to the weekday the window *started* on.
 * Start is inclusive, end is exclusive.
 */
export function isWindowActive(window: DailyWindow, at: Date, timeZone: string): boolean {
  const { weekday, minutes } = localClock(at, timeZone);
  const start = timeToMinutes(window.start);
  const end = timeToMinutes(window.end);
  if (start < end) {
    return window.weekdays.includes(weekday) && minutes >= start && minutes < end;
  }
  const yesterday = (weekday + 6) % 7;
  return (window.weekdays.includes(weekday) && minutes >= start) || (window.weekdays.includes(yesterday) && minutes < end);
}

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "15:00" -> "3:00 PM" */
export function formatTime12h(t: string): string {
  const total = timeToMinutes(t);
  const h = Math.floor(total / 60);
  const m = total % 60;
  const suffix = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** {weekdays:[2,3,4,5], 15:00-18:00} -> "Tue–Fri, 3:00 PM–6:00 PM" */
export function describeWindow(w: DailyWindow): string {
  const days = [...w.weekdays].sort((a, b) => a - b);
  const consecutive = days.length > 2 && days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  const dayText = days.length === 7 ? "Every day" : consecutive
    ? `${DAY_SHORT[days[0]]}–${DAY_SHORT[days[days.length - 1]]}`
    : days.map((d) => DAY_SHORT[d]).join(", ");
  return `${dayText}, ${formatTime12h(w.start)}–${formatTime12h(w.end)}`;
}
