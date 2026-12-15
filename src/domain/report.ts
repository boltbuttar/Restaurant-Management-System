/** Report ranges, comparisons and CSV. Pure: dates are local "YYYY-MM-DD" keys. */
import Papa from "papaparse";
import { addDays } from "./availability";
import { neutralizeCell } from "./menu-csv";
import { centsToDecimalString } from "./money";

export type Totals = {
  orders: number;
  gross_cents: number;
  discount_cents: number;
  net_cents: number;
  service_cents: number;
  tax_cents: number;
  tip_cents: number;
  total_cents: number;
  refunded_cents: number;
};
/** What get_report() returns. */
export type Report = {
  totals: Totals;
  previous: Totals;
  by_day: { day: string; orders: number; net_cents: number }[];
  by_type: { key: "pickup" | "dine_in" | "delivery"; orders: number; net_cents: number }[];
  by_payment: { key: "card" | "counter"; orders: number; total_cents: number }[];
  items: { name: string; category: string | null; quantity: number; cents: number }[];
  hours: { weekday: number; hour: number; orders: number }[];
  kitchen: { orders: number; median_minutes: number | null; p90_minutes: number | null };
  cancelled: number;
  guests: { reservations: number; covers: number; walk_ins: number; walk_in_covers: number; no_shows: number; cancelled: number };
};

export const MAX_RANGE_DAYS = 366;
export const PRESETS = [
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "90d", label: "Last 90 days" },
  { key: "month", label: "This month" },
  { key: "last-month", label: "Last month" },
] as const;
export type PresetKey = (typeof PRESETS)[number]["key"];
export type Range = { key: PresetKey | "custom"; from: string; to: string };

const isDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);

/** Inclusive: one day is 1. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/** URL parameters -> a valid range. Anything odd falls back to the last 30 days. */
export function parseRange(sp: { range?: unknown; from?: unknown; to?: unknown }, today: string): Range {
  if (isDate(sp.from) && isDate(sp.to)) {
    const [from, to] = sp.from <= sp.to ? [sp.from, sp.to] : [sp.to, sp.from];
    if (daysBetween(from, to) <= MAX_RANGE_DAYS) return { key: "custom", from, to };
  }
  const first = `${today.slice(0, 8)}01`;
  switch (sp.range) {
    case "today": return { key: "today", from: today, to: today };
    case "7d": return { key: "7d", from: addDays(today, -6), to: today };
    case "90d": return { key: "90d", from: addDays(today, -89), to: today };
    case "month": return { key: "month", from: first, to: today };
    case "last-month": {
      const end = addDays(first, -1);
      return { key: "last-month", from: `${end.slice(0, 8)}01`, to: end };
    }
    default: return { key: "30d", from: addDays(today, -29), to: today };
  }
}

/** Relative change, or null when there is nothing to compare with. */
export const change = (now: number, before: number): number | null => (before === 0 ? null : (now - before) / before);

export const averageOrder = (t: Totals) => (t.orders ? Math.round(t.net_cents / t.orders) : 0);

const utc = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...o });
  return (key: string) => f.format(new Date(`${key}T00:00:00Z`));
};
/** "Dec 3" */
export const shortDate = utc({});
/** "Dec 3, 2026" */
export const fullDate = utc({ year: "numeric" });
const weekdayDate = utc({ weekday: "short" });

export type Bucket = { from: string; to: string; label: string; orders: number; net_cents: number };

/** Chart columns: days, or weeks when days would be too thin to read. */
export function chartBuckets(days: Report["by_day"]): Bucket[] {
  const size = days.length > 62 ? 7 : 1;
  const out: Bucket[] = [];
  for (let i = 0; i < days.length; i += size) {
    const part = days.slice(i, i + size);
    const [from, to] = [part[0].day, part.at(-1)!.day];
    out.push({
      from, to,
      label: from === to ? weekdayDate(from) : `${shortDate(from)} – ${shortDate(to)}`,
      orders: part.reduce((s, d) => s + d.orders, 0),
      net_cents: part.reduce((s, d) => s + d.net_cents, 0),
    });
  }
  return out;
}

/** Round gridline values from 0 up to at least `max`. */
export function axisTicks(max: number): number[] {
  if (max <= 0) return [0];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => i * step);
}

/**
 * Average orders per hour for each weekday (Monday first). Averages, not sums,
 * so a range with five Fridays doesn't make Friday look busier than it is.
 */
export function peakHours(hours: Report["hours"], from: string, to: string) {
  if (!hours.length) return null;
  const count = Array<number>(7).fill(0);
  for (let d = from; d <= to; d = addDays(d, 1)) count[new Date(`${d}T00:00:00Z`).getUTCDay()]++;
  const first = Math.min(...hours.map((h) => h.hour)), last = Math.max(...hours.map((h) => h.hour));
  const columns = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const rows = [1, 2, 3, 4, 5, 6, 0].filter((w) => count[w] > 0).map((weekday) => ({
    weekday,
    cells: columns.map((hour) => (hours.find((h) => h.weekday === weekday && h.hour === hour)?.orders ?? 0) / count[weekday]),
  }));
  return { columns, rows, max: Math.max(...rows.flatMap((r) => r.cells)) };
}

/** 18 -> "6p" */
export const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "a" : "p"}`;

// --------------------------------------------------------------------- CSV
type Cell = string | number | null;
/** Text cells are protected against spreadsheet formula injection; amounts are ours. */
export const toCsv = (fields: string[], rows: Cell[][]) =>
  Papa.unparse({ fields, data: rows.map((r) => r.map((c) => (typeof c === "string" ? neutralizeCell(c) : c))) });

export const daysCsv = (r: Report) =>
  toCsv(["date", "orders", "net_sales"], r.by_day.map((d) => [d.day, d.orders, centsToDecimalString(d.net_cents)]));

export const itemsCsv = (r: Report) =>
  toCsv(["item", "category", "quantity", "sales"], r.items.map((i) => [i.name, i.category, i.quantity, centsToDecimalString(i.cents)]));
