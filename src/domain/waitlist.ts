/**
 * Wait estimate: play the line forward. Everyone ahead gets the first table
 * that fits them, then this party gets the next one. Pure and approximate on
 * purpose: guests are told "about 20 minutes", never a promise.
 */
import { turnMinutes } from "./availability";

/** What get_wait_load() returns. */
export type WaitLoad = {
  tables: { max: number; free_at: string; booked: { from: string; to: string }[] }[];
  /** Party sizes already waiting, in order. */
  ahead: number[];
};

const MIN = 60_000;

/** Minutes until a table is likely free, rounded up to 5. Null: no single table is big enough. */
export function estimateWait(load: WaitLoad, party: number, now: Date, turnTimes: Record<string, number>): number | null {
  const tables = load.tables.map((t) => ({
    max: t.max,
    free: Math.max(now.getTime(), Date.parse(t.free_at)),
    booked: t.booked.map((b) => ({ from: Date.parse(b.from), to: Date.parse(b.to) })).sort((a, b) => a.from - b.from),
  }));

  /** Seat a party at the earliest fitting table (the smallest, on a tie). Returns when. */
  const place = (size: number): number | null => {
    const turn = turnMinutes(turnTimes, size) * MIN;
    let best: { table: (typeof tables)[number]; at: number } | null = null;
    for (const table of tables) {
      if (table.max < size) continue;
      let at = table.free;
      // A walk-in's turn can be cut a little short, so only skip a gap under half a turn.
      for (const b of table.booked) if (at < b.to && at + turn / 2 > b.from) at = b.to;
      if (!best || at < best.at || (at === best.at && table.max < best.table.max)) best = { table, at };
    }
    if (!best) return null;
    best.table.free = best.at + turn;
    return best.at;
  };

  for (const size of load.ahead) place(size);
  const at = place(party);
  return at === null ? null : Math.ceil((at - now.getTime()) / MIN / 5) * 5;
}

export function waitText(minutes: number | null): string {
  if (minutes === null) return "Ask our team";
  if (minutes === 0) return "No wait";
  if (minutes < 60) return `About ${minutes} min`;
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return `About ${h} hr${m ? ` ${m} min` : ""}`;
}
