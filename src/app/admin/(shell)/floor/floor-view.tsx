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
import { formatCents } from "@/domain/money";
import { floorState, type Bill, type FloorState, type FloorTable } from "@/domain/reservation-state";
import type { WaitLoad } from "@/domain/waitlist";
import { setTableStatus } from "@/server/actions/reservations";
import type { WaitlistRow } from "@/server/queries/reservations";
import type { TableStatus } from "@/types/database";
import { AreaLabels, FloorGrid, tableBox } from "./floor-grid";
import { SeatForm } from "./seat-form";
import { WaitlistPanel } from "./waitlist-panel";

const STATE: Record<FloorState, { label: string; box: string; dot: string }> = {
  available: { label: "Available", box: "border-ok bg-ok/10", dot: "bg-ok" },
  reserved: { label: "Reserved", box: "border-warn bg-warn/10 border-dashed", dot: "bg-warn" },
  occupied: { label: "Occupied", box: "border-char bg-char text-paper", dot: "bg-char" },
  needs_cleaning: { label: "Needs cleaning", box: "border-danger bg-danger/10", dot: "bg-danger" },
};
const STATES = Object.keys(STATE) as FloorState[];

type Props = {
  tables: FloorTable[];
  waitlist: WaitlistRow[];
  load: WaitLoad;
  turnTimes: Record<string, number>;
  restaurant: string;
  timeZone: string;
  serverNow: number;
};

export function FloorView({ tables, waitlist, load, turnTimes, restaurant, timeZone, serverNow }: Props) {
  const minute = useMinute();
  // The first paint uses the server's clock so it matches the HTML.
  const now = new Date(minute === 0 ? serverNow : Math.max(minute * 60_000, serverNow));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [seatingId, setSeatingId] = useState<string | null>(null);
  // Null again by itself when someone else seats or removes that party.
  const waiting = waitlist.find((w) => w.id === seatingId) ?? null;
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
        {waiting && (
          <p role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-ember/10 px-4 py-2 text-sm">
            <span>Choose a free table for <strong>{waiting.guest_name}</strong>, {guests(waiting.party_size)}.</span>
            <Button size="sm" onClick={() => setSeatingId(null)}>Stop</Button>
          </p>
        )}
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
                {t.current && (
                  <span className="tabular text-xs">
                    {t.current.bill.ready > 0 ? <strong className="rounded bg-ok px-1 text-white">Ready</strong>
                      : t.current.bill.due_cents > 0 ? formatCents(t.current.bill.due_cents)
                        : <>till {clock(t.current.ends_at)}</>}
                  </span>
                )}
              </button>
            );
          })}
        </FloorGrid>
      </div>

      <div className="space-y-6">
        <section aria-label="Selected table" className="rounded-xl border border-line bg-paper p-5">
          {selected ? (
            <TablePanel
              key={`${selected.id}-${waiting?.id}`}
              table={selected}
              others={floor.filter((t) => t.id !== selected.id && t.status === "available")}
              waiting={waiting}
              turnTimes={turnTimes}
              clock={clock}
              now={now.getTime()}
              today={localDateKey(now, timeZone)}
              onSeated={() => setSeatingId(null)}
            />
          ) : <p className="text-sm text-smoke">Choose a table to seat guests, mark it clean or see its bookings.</p>}
        </section>
        <WaitlistPanel entries={waitlist} load={load} turnTimes={turnTimes} restaurant={restaurant} now={now.getTime()} seatingId={waiting?.id ?? null} onSeat={setSeatingId} />
      </div>
    </div>
  );
}

type PanelProps = {
  table: FloorTable & ReturnType<typeof floorState>;
  others: FloorTable[];
  waiting: WaitlistRow | null;
  turnTimes: Record<string, number>;
  clock: (iso: string) => string;
  now: number;
  today: string;
  onSeated: () => void;
};

function TablePanel({ table: t, others, waiting, turnTimes, clock, now, today, onSeated }: PanelProps) {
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

      {t.status === "available" && <SeatForm table={t} others={others} waiting={waiting} turnTimes={turnTimes} now={now} clock={clock} onSeated={onSeated} />}
      {t.current && <BillSummary visitId={t.current.id} bill={t.current.bill} />}

      {/* A seated party is finished from its own row below. */}
      {!t.current && (
        <div className="flex flex-wrap gap-2">
          {t.status !== "available" && <Button size="sm" variant="primary" disabled={pending} onClick={() => mark("available")}>{t.status === "needs_cleaning" ? "Mark clean" : "Mark free"}</Button>}
          {t.status !== "needs_cleaning" && <Button size="sm" disabled={pending} onClick={() => mark("needs_cleaning")}>Needs cleaning</Button>}
        </div>
      )}

      {t.bookings.length > 0 && (
        <ul className="space-y-4 border-t border-line pt-4">
          {t.bookings.map((b) => (
            <li key={b.id} className="space-y-2 text-sm">
              <div className="flex items-start justify-between gap-2">
                <Link href={b.status === "seated" ? `/admin/floor/visit/${b.id}` : `/admin/reservations/${b.id}`} className="hover:text-ember">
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

function BillSummary({ visitId, bill }: { visitId: string; bill: Bill }) {
  const food = [bill.cooking > 0 && `${bill.cooking} in the kitchen`, bill.ready > 0 && `${bill.ready} ready to serve`].filter(Boolean).join(", ");
  return (
    <div className="space-y-3 border-t border-line pt-4 text-sm">
      <p className="tabular flex justify-between">
        <span>{bill.orders === 0 ? "Nothing ordered yet" : bill.due_cents > 0 ? "To pay" : "All paid"}</span>
        {bill.orders > 0 && <strong>{formatCents(bill.due_cents || bill.total_cents)}</strong>}
      </p>
      {food && <p className="text-smoke">{food}</p>}
      <div className="flex flex-wrap gap-2">
        <ButtonLink size="sm" variant="primary" href={`/admin/floor/visit/${visitId}/order`}>Take order</ButtonLink>
        <ButtonLink size="sm" href={`/admin/floor/visit/${visitId}`}>Open bill</ButtonLink>
      </div>
    </div>
  );
}
