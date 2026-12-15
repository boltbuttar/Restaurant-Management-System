"use client";
/** The line at the door: add parties, tell them their table is ready, seat them. */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Button, Card, Field, fieldAria, Input } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import { guests } from "@/domain/availability";
import { estimateWait, waitText, type WaitLoad } from "@/domain/waitlist";
import { formatUsPhone } from "@/lib/format";
import { addToWaitlist, setWaitlistStatus } from "@/server/actions/waitlist";
import type { WaitlistRow } from "@/server/queries/reservations";

const EMPTY = { name: "", party: "2", phone: "", email: "", notes: "" };

export function WaitlistPanel({ entries, load, turnTimes, restaurant, now, seatingId, onSeat }: {
  entries: WaitlistRow[];
  load: WaitLoad;
  turnTimes: Record<string, number>;
  restaurant: string;
  now: number;
  /** The party a table is being chosen for. */
  seatingId: string | null;
  onSeat: (id: string | null) => void;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const add = useAction(addToWaitlist);
  const status = useAction(setWaitlistStatus);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const party = Number(form.party);
  const errors = add.fieldErrors;
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value }) });
  const move = async (id: string, to: "notified" | "left") => {
    await status.run(id, to);
    router.refresh();
  };

  return (
    <Card title={`Waitlist (${entries.length})`} actions={<Button size="sm" aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? "Close" : "Add party"}</Button>}>
      <div className="space-y-5">
        {adding && (
          <form
            noValidate
            className="space-y-3 border-b border-line pb-5"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await add.run(form);
              if (!r.ok) return;
              setForm(EMPTY);
              setAdding(false);
              router.refresh();
            }}
          >
            <Field label="Name" htmlFor="w-name" error={errors.name}><Input {...fieldAria("w-name", errors.name)} {...field("name")} maxLength={100} autoFocus /></Field>
            <Field label="Guests" htmlFor="w-party" error={errors.party}><Input {...fieldAria("w-party", errors.party)} {...field("party")} type="number" min={1} max={60} /></Field>
            <Field label="Phone (optional)" htmlFor="w-phone" error={errors.phone}><Input {...fieldAria("w-phone", errors.phone)} {...field("phone")} type="tel" maxLength={30} /></Field>
            <Field label="Email (optional)" htmlFor="w-email" error={errors.email} hint="They get an email when their table is ready."><Input {...fieldAria("w-email", errors.email, true)} {...field("email")} type="email" maxLength={254} /></Field>
            <Field label="Note (optional)" htmlFor="w-notes"><Input id="w-notes" {...field("notes")} maxLength={200} /></Field>
            {party >= 1 && <p className="text-sm" aria-live="polite">Tell them: <strong>{waitText(estimateWait(load, party, new Date(now), turnTimes))}</strong></p>}
            <Button type="submit" variant="primary" disabled={add.pending}>Add to waitlist</Button>
          </form>
        )}
        {entries.length === 0 && !adding && <p className="text-sm text-smoke">Nobody is waiting.</p>}
        {entries.length > 0 && (
          <ol className="space-y-5">
            {entries.map((w) => {
              const waited = Math.max(0, Math.floor((now - Date.parse(w.created_at)) / 60_000));
              const text = `${w.guest_name.split(" ")[0]}, your table at ${restaurant} is ready. Please come to the host stand.`;
              return (
                <li key={w.id} className="space-y-2 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <p>
                      <span className="font-medium">{w.guest_name}</span>, {guests(w.party_size)}
                      <span className={`tabular block ${w.quoted_minutes !== null && waited > w.quoted_minutes ? "text-warn" : "text-smoke"}`}>
                        Waiting {waited} min{w.quoted_minutes !== null && `, told ${w.quoted_minutes}`}
                      </span>
                    </p>
                    {w.status === "notified" && <Badge tone="ok">Told</Badge>}
                  </div>
                  {w.notes && <p className="text-smoke">“{w.notes}”</p>}
                  {w.guest_phone && (
                    <p className="flex gap-3">
                      <a href={`tel:${w.guest_phone}`} className="text-ember hover:underline">{formatUsPhone(w.guest_phone)}</a>
                      <a href={`sms:${w.guest_phone}?&body=${encodeURIComponent(text)}`} className="text-ember hover:underline">Text them</a>
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="primary" aria-pressed={seatingId === w.id} onClick={() => onSeat(seatingId === w.id ? null : w.id)}>
                      {seatingId === w.id ? "Choosing table…" : "Seat"}
                    </Button>
                    {w.status === "waiting" && <Button size="sm" disabled={status.pending} onClick={() => move(w.id, "notified")}>Table ready</Button>}
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={status.pending}
                      onClick={async () => {
                        const yes = await confirm({ title: `Take ${w.guest_name} off the waitlist?`, body: "They lose their place in line.", confirmLabel: "Remove", destructive: true });
                        if (yes) await move(w.id, "left");
                      }}
                    >
                      Remove
                    </Button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Card>
  );
}
