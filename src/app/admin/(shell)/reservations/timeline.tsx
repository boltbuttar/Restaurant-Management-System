import Link from "next/link";
import { cn } from "@/components/ui";
import { guests } from "@/domain/availability";
import { formatClock } from "@/domain/hours";
import type { ReservationRow, TableRow } from "@/server/queries/reservations";

const HOUR = 3_600_000;
const BAR: Partial<Record<ReservationRow["status"], string>> = {
  pending: "border-warn bg-warn/10 border-dashed",
  confirmed: "border-ok bg-ok/10",
  seated: "border-ember bg-ember/15",
  completed: "border-line bg-mist text-smoke",
};

/** The day by table: one row per table, one bar per booking. The list above carries the same facts for screen readers. */
export function Timeline({ reservations, tables, timeZone, now }: { reservations: (ReservationRow & { tableIds: string[] })[]; tables: TableRow[]; timeZone: string; now: Date }) {
  if (!reservations.length) return null;
  const from = Math.floor(Math.min(...reservations.map((r) => Date.parse(r.starts_at))) / HOUR) * HOUR;
  const to = Math.max(from + 6 * HOUR, Math.ceil(Math.max(...reservations.map((r) => Date.parse(r.ends_at))) / HOUR) * HOUR);
  const hours = Array.from({ length: (to - from) / HOUR }, (_, i) => from + i * HOUR);
  const pct = (ms: number) => `${((ms - from) / (to - from)) * 100}%`;
  const showNow = now.getTime() > from && now.getTime() < to;

  return (
    <section aria-labelledby="timeline" className="mt-8">
      <h2 id="timeline" className="mb-3 text-sm font-semibold">By table</h2>
      <div className="overflow-x-auto rounded-xl border border-line bg-paper">
        <div className="min-w-2xl" style={{ width: `max(100%, ${hours.length * 5 + 6}rem)` }}>
          <div className="flex border-b border-line text-xs text-smoke">
            <div className="sticky left-0 z-10 w-24 shrink-0 border-r border-line bg-paper px-3 py-2">Table</div>
            <div className="tabular relative flex flex-1">
              {hours.map((h) => <div key={h} className="flex-1 py-2 pl-1">{formatClock(new Date(h), timeZone)}</div>)}
            </div>
          </div>
          {tables.map((t) => (
            <div key={t.id} className="flex border-b border-line last:border-0">
              <div className="sticky left-0 z-10 w-24 shrink-0 border-r border-line bg-paper px-3 py-2 text-sm">
                <span className="font-medium">{t.label}</span> <span className="text-xs text-smoke">seats {t.seats_max}</span>
              </div>
              <div className="relative h-11 flex-1" style={{ backgroundImage: "linear-gradient(to right, var(--color-line) 1px, transparent 1px)", backgroundSize: `${100 / hours.length}% 100%` }}>
                {reservations.filter((r) => r.tableIds.includes(t.id)).map((r) => {
                  const a = Date.parse(r.starts_at), b = Date.parse(r.ends_at);
                  return (
                    <Link key={r.id} href={`/admin/reservations/${r.id}`} title={`${r.guest_name}, ${guests(r.party_size)}, ${formatClock(new Date(a), timeZone)} to ${formatClock(new Date(b), timeZone)}`}
                      className={cn("absolute inset-y-1 overflow-hidden rounded-md border px-2 py-1.5 text-xs whitespace-nowrap hover:shadow", BAR[r.status])}
                      style={{ left: pct(a), width: `calc(${pct(from + b - a)} - 2px)` }}>
                      <span className="font-medium">{r.guest_name}</span> {r.party_size}
                    </Link>
                  );
                })}
                {showNow && <div aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-ember" style={{ left: pct(now.getTime()) }} />}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
