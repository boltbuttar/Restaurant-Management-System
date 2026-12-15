"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ReservationActions, ReservationBadge } from "@/components/admin/reservation-actions";
import { Button, ButtonLink, cn } from "@/components/ui";
import { useAction } from "@/components/ui/use-action";
import { useMinute } from "@/components/ui/use-minute";
import { guests } from "@/domain/availability";
import { formatClock, localDateKey } from "@/domain/hours";
import { floorState, type FloorState, type FloorTable } from "@/domain/reservation-state";
import { setTableStatus } from "@/server/actions/reservations";
import type { TableStatus } from "@/types/database";
import { AreaLabels, FloorGrid, tableBox } from "./floor-grid";

const STATE: Record<FloorState, { label: string; box: string; dot: string }> = {
  available: { label: "Available", box: "border-ok bg-ok/10", dot: "bg-ok" },
  reserved: { label: "Reserved", box: "border-warn bg-warn/10 border-dashed", dot: "bg-warn" },
  occupied: { label: "Occupied", box: "border-char bg-char text-paper", dot: "bg-char" },
  needs_cleaning: { label: "Needs cleaning", box: "border-danger bg-danger/10", dot: "bg-danger" },
};
const STATES = Object.keys(STATE) as FloorState[];

export function FloorView({ tables, timeZone, serverNow }: { tables: FloorTable[]; timeZone: string; serverNow: number }) {
  const minute = useMinute();
  // The first paint uses the server's clock so it matches the HTML.
  const now = new Date(minute === 0 ? serverNow : Math.max(minute * 60_000, serverNow));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const floor = tables.map((t) => ({ ...t, ...floorState(t, now) }));
  const selected = floor.find((t) => t.id === selectedId);
  const clock = (iso: string) => formatClock(new Date(iso), timeZone);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <div className="min-w-0">
        <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {STATES.map((s) => (
            <li key={s} className="flex items-center gap-2">
              <span aria-hidden className={cn("size-2.5 rounded-full", STATE[s].dot)} />
              {STATE[s].label} <span className="tabular font-semibold">{floor.filter((t) => t.state === s).length}</span>
            </li>
          ))}
        </ul>
        <FloorGrid>
          <AreaLabels tables={tables} />
          {floor.map((t) => {
            const who = t.current?.guest_name ?? (t.state === "reserved" ? t.next?.guest_name : null);
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={t.id === selectedId}
                onClick={() => setSelectedId(t.id === selectedId ? null : t.id)}
                style={tableBox(t)}
                className={cn(
                  "absolute flex flex-col items-center justify-center overflow-hidden border-2 p-1 text-center leading-tight",
                  t.shape === "round" ? "rounded-full" : "rounded-xl",
                  STATE[t.state].box,
                  t.id === selectedId && "ring-2 ring-ember ring-offset-2",
                )}
              >
                <span className="font-semibold">{t.label}</span>
                <span className="sr-only">{STATE[t.state].label}, seats {t.seats_max}</span>
                <span className="max-w-full truncate text-xs">{who ?? <span aria-hidden>{t.state === "needs_cleaning" ? "Clean" : `${t.seats_max} seats`}</span>}</span>
                {t.state === "reserved" && <span className="tabular text-xs">{clock(t.next!.starts_at)}</span>}
                {t.current && <span className="tabular text-xs">till {clock(t.current.ends_at)}</span>}
              </button>
            );
          })}
        </FloorGrid>
      </div>

      <aside aria-live="polite" className="h-fit rounded-xl border border-line bg-paper p-5">
        {selected ? <TablePanel key={selected.id} table={selected} clock={clock} now={now.getTime()} today={localDateKey(now, timeZone)} /> : <p className="text-sm text-smoke">Choose a table to seat guests, mark it clean or see its bookings.</p>}
      </aside>
    </div>
  );
}

function TablePanel({ table: t, clock, now, today }: { table: FloorTable & ReturnType<typeof floorState>; clock: (iso: string) => string; now: number; today: string }) {
  const router = useRouter();
  const { run, pending } = useAction(setTableStatus);
  const mark = async (s: TableStatus) => {
    await run(t.id, s);
    router.refresh();
  };
  const since = t.current?.seated_at ?? (t.status === "available" ? null : t.status_changed_at);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Table {t.label}</h2>
        <p className="text-sm text-smoke">{t.area}, {t.seats_min === t.seats_max ? t.seats_max : `${t.seats_min}–${t.seats_max}`} guests{!t.is_bookable && ", not booked online"}</p>
        <p className="mt-2 flex items-center gap-2 text-sm font-medium">
          <span aria-hidden className={cn("size-2.5 rounded-full", STATE[t.state].dot)} />
          {STATE[t.state].label}{since && <span className="font-normal text-smoke">since {clock(since)}</span>}
        </p>
      </div>

      {/* A seated reservation is finished from its own row below. */}
      {!t.current && (
        <div className="flex flex-wrap gap-2">
          {t.status !== "available" && <Button size="sm" variant="primary" disabled={pending} onClick={() => mark("available")}>{t.status === "needs_cleaning" ? "Mark clean" : "Mark free"}</Button>}
          {t.status === "available" && <Button size="sm" disabled={pending} onClick={() => mark("occupied")}>Mark occupied</Button>}
          {t.status !== "needs_cleaning" && <Button size="sm" disabled={pending} onClick={() => mark("needs_cleaning")}>Needs cleaning</Button>}
        </div>
      )}

      {t.bookings.length > 0 && (
        <ul className="space-y-4 border-t border-line pt-4">
          {t.bookings.map((b) => (
            <li key={b.id} className="space-y-2 text-sm">
              <div className="flex items-start justify-between gap-2">
                <Link href={`/admin/reservations/${b.id}`} className="hover:text-ember">
                  <span className="font-medium">{b.guest_name}</span>, {guests(b.party_size)}
                  <span className="tabular block text-smoke">{clock(b.starts_at)} to {clock(b.ends_at)}</span>
                </Link>
                <ReservationBadge status={b.status} />
              </div>
              {(b.notes || b.staff_notes) && <p className="text-smoke">{[b.notes && `“${b.notes}”`, b.staff_notes].filter(Boolean).join(" · ")}</p>}
              <ReservationActions reservation={b} now={now} />
            </li>
          ))}
        </ul>
      )}
      <ButtonLink size="sm" href={`/admin/reservations/new?date=${today}&table=${t.id}`}>Book this table</ButtonLink>
    </div>
  );
}
