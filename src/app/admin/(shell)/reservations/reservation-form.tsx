"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, Card, Checkbox, Field, fieldAria, Input, Textarea } from "@/components/ui";
import { useAction } from "@/components/ui/use-action";
import { turnMinutes } from "@/domain/availability";
import { findBusyTables, saveReservation } from "@/server/actions/reservations";

export type ReservationValues = {
  party: string;
  date: string;
  time: string;
  durationMinutes: string;
  name: string;
  email: string;
  phone: string;
  notes: string;
  staffNotes: string;
  tableIds: string[];
};
type TableOption = { id: string; label: string; area: string; seats_min: number; seats_max: number };

export function ReservationForm({ id, initial, tables, turnTimes }: { id: string | null; initial: ReservationValues; tables: TableOption[]; turnTimes: Record<string, number> }) {
  const router = useRouter();
  const { run, pending, fieldErrors: e } = useAction(saveReservation);
  const [v, setV] = useState(initial);
  const [notify, setNotify] = useState(true);
  const [ownLength, setOwnLength] = useState(id !== null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  const party = Number(v.party) || 0;
  // The length follows the party size until someone sets it by hand.
  const duration = ownLength ? v.durationMinutes : String(turnMinutes(turnTimes, party));
  const { date, time } = v;

  useEffect(() => {
    let stale = false;
    const t = setTimeout(async () => {
      const ids = await findBusyTables({ date, time, durationMinutes: Number(duration), ignoreId: id }).catch(() => null);
      if (!stale && ids) setBusy(new Set(ids));
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [date, time, duration, id]);

  const set = (k: keyof ReservationValues) => (ev: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: ev.target.value });
  const toggle = (t: string) => setV({ ...v, tableIds: v.tableIds.includes(t) ? v.tableIds.filter((x) => x !== t) : [...v.tableIds, t] });
  const chosen = tables.filter((t) => v.tableIds.includes(t.id));
  const seats = chosen.reduce((n, t) => n + t.seats_max, 0);
  const areas = [...new Set(tables.map((t) => t.area))];

  return (
    <form
      noValidate
      className="grid gap-6 lg:grid-cols-[1fr_20rem]"
      onSubmit={async (ev) => {
        ev.preventDefault();
        const r = await run(id, { ...v, durationMinutes: duration, notify });
        if (r.ok) router.push(`/admin/reservations?date=${v.date}`);
      }}
    >
      <div className="space-y-6">
        <Card title="When">
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Guests" htmlFor="party" error={e.party}><Input {...fieldAria("party", e.party)} type="number" min={1} max={60} value={v.party} onChange={set("party")} /></Field>
            <Field label="Date" htmlFor="date" error={e.date}><Input {...fieldAria("date", e.date)} type="date" value={v.date} onChange={set("date")} /></Field>
            <Field label="Time" htmlFor="time" error={e.time}><Input {...fieldAria("time", e.time)} type="time" step={300} value={v.time} onChange={set("time")} /></Field>
            <Field label="Minutes" htmlFor="duration" error={e.durationMinutes}>
              <Input {...fieldAria("duration", e.durationMinutes)} type="number" min={30} max={480} step={15} value={duration} onChange={(ev) => { setOwnLength(true); setV({ ...v, durationMinutes: ev.target.value }); }} />
            </Field>
          </div>
        </Card>
        <Card title="Guest">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="name" error={e.name} className="sm:col-span-2"><Input {...fieldAria("name", e.name)} maxLength={100} value={v.name} onChange={set("name")} /></Field>
            <Field label="Phone" htmlFor="phone" error={e.phone}><Input {...fieldAria("phone", e.phone)} type="tel" maxLength={30} value={v.phone} onChange={set("phone")} /></Field>
            <Field label="Email (optional)" htmlFor="email" error={e.email}><Input {...fieldAria("email", e.email)} type="email" maxLength={254} value={v.email} onChange={set("email")} /></Field>
            <Field label="Guest's note" htmlFor="notes" error={e.notes} hint="The guest can see this."><Textarea {...fieldAria("notes", e.notes, true)} maxLength={500} value={v.notes} onChange={set("notes")} /></Field>
            <Field label="Staff note" htmlFor="staffNotes" error={e.staffNotes} hint="Only staff see this."><Textarea {...fieldAria("staffNotes", e.staffNotes, true)} maxLength={500} value={v.staffNotes} onChange={set("staffNotes")} /></Field>
          </div>
          {v.email && <Checkbox className="mt-4" checked={notify} onChange={(ev) => setNotify(ev.target.checked)} label={id ? "Email the guest if the time or party size changes" : "Email the guest a confirmation"} />}
        </Card>
      </div>

      <div className="space-y-4">
        <Card title="Table">
          <p className="mb-4 text-sm text-smoke" role="status">
            {chosen.length === 0 ? "None picked: we'll choose the best free table." : `Table ${chosen.map((t) => t.label).join(" + ")}: seats ${seats}.`}
            {chosen.length > 0 && seats < party && <span className="text-warn"> That&apos;s fewer than {party} guests.</span>}
          </p>
          {areas.map((a) => (
            <fieldset key={a} className="mb-4">
              <legend className="mb-2 text-sm font-medium">{a}</legend>
              <div className="space-y-1.5">
                {tables.filter((t) => t.area === a).map((t) => (
                  <Checkbox key={t.id} className="flex!" checked={v.tableIds.includes(t.id)} disabled={busy.has(t.id) && !v.tableIds.includes(t.id)} onChange={() => toggle(t.id)}
                    label={<span className={busy.has(t.id) ? "text-smoke" : undefined}>{t.label} <span className="text-smoke">({t.seats_min === t.seats_max ? t.seats_max : `${t.seats_min}–${t.seats_max}`} guests){busy.has(t.id) && ", booked then"}</span></span>} />
                ))}
              </div>
            </fieldset>
          ))}
          {e.tableIds && <p role="alert" className="text-sm text-danger">{e.tableIds}</p>}
        </Card>
        <Button type="submit" variant="primary" className="w-full" disabled={pending}>{pending ? "Saving…" : id ? "Save changes" : "Book table"}</Button>
      </div>
    </form>
  );
}
