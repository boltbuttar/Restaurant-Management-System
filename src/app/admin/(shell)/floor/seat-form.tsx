"use client";
/** Seat a party without a reservation at this table, or at several joined ones. */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Checkbox, Field, Input } from "@/components/ui";
import { useAction } from "@/components/ui/use-action";
import { turnMinutes } from "@/domain/availability";
import type { FloorTable } from "@/domain/reservation-state";
import { seatWalkIn } from "@/server/actions/reservations";
import type { WaitlistRow } from "@/server/queries/reservations";

export function SeatForm({ table, others, waiting, turnTimes, now, clock, onSeated }: {
  table: FloorTable;
  /** Other free tables, to join with this one. */
  others: FloorTable[];
  waiting: WaitlistRow | null;
  turnTimes: Record<string, number>;
  now: number;
  clock: (iso: string) => string;
  onSeated: () => void;
}) {
  const router = useRouter();
  const { run, pending } = useAction(seatWalkIn);
  const [party, setParty] = useState(String(waiting?.party_size ?? Math.min(2, table.seats_max)));
  const [name, setName] = useState(waiting?.guest_name ?? "");
  const [joined, setJoined] = useState<string[]>([]);

  const tables = [table, ...others.filter((t) => joined.includes(t.id))];
  const seats = tables.reduce((n, t) => n + t.seats_max, 0);
  const size = Number(party);
  const next = tables.flatMap((t) => t.bookings).filter((b) => b.status !== "seated").sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  const left = next ? Math.floor((Date.parse(next.starts_at) - now) / 60_000) : null;
  const short = left !== null && left > 0 && left < turnMinutes(turnTimes, size || 2);

  return (
    <form
      noValidate
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await run({ tableIds: tables.map((t) => t.id), party: size, name, waitlistId: waiting?.id ?? null });
        if (r.ok) onSeated();
        router.refresh();
      }}
    >
      <div className="grid grid-cols-[5rem_1fr] gap-3">
        <Field label="Guests" htmlFor="seat-party"><Input id="seat-party" type="number" inputMode="numeric" min={1} max={60} value={party} onChange={(e) => setParty(e.target.value)} /></Field>
        <Field label="Name (optional)" htmlFor="seat-name"><Input id="seat-name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      </div>
      {others.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm">Join with another table{joined.length > 0 && ` (${joined.length})`}</summary>
          <div className="mt-2 grid max-h-40 grid-cols-2 gap-2 overflow-y-auto">
            {others.map((t) => (
              <Checkbox
                key={t.id}
                label={`${t.label} (${t.seats_max})`}
                checked={joined.includes(t.id)}
                onChange={(e) => setJoined(e.target.checked ? [...joined, t.id] : joined.filter((x) => x !== t.id))}
              />
            ))}
          </div>
        </details>
      )}
      <div aria-live="polite" className="space-y-1 text-sm text-warn empty:hidden">
        {size > seats && <p>That&apos;s {size} guests for {seats} seats.</p>}
        {short && <p>Booked for {next.guest_name} at {clock(next.starts_at)}, so they have about {left} min.</p>}
      </div>
      <Button type="submit" variant="primary" disabled={pending}>{waiting ? `Seat ${waiting.guest_name.split(" ")[0]}` : "Seat walk-in"}</Button>
    </form>
  );
}
