"use client";
import { Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button, Card, Field, fieldAria, Input } from "@/components/ui";
import { useAction } from "@/components/ui/use-action";
import { fullDate } from "@/domain/report";
import { addClosure, removeClosure } from "@/server/actions/settings";

/** Holidays and private events: closed all day. */
export function Closures({ closures, today }: { closures: { id: string; date: string; reason: string | null }[]; today: string }) {
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const add = useAction(addClosure);
  const remove = useAction(removeClosure);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const r = await add.run({ date, reason });
    if (!r.ok) return;
    setDate("");
    setReason("");
    const n = r.data.bookings;
    if (n) toast.warning(`${n} reservation${n === 1 ? " is" : "s are"} booked for ${fullDate(date)}. Please contact the guests and cancel ${n === 1 ? "it" : "them"}.`, { duration: 15_000 });
  }

  return (
    <Card title="Holidays and closed days">
      {closures.length === 0 ? (
        <p className="text-sm text-smoke">No closed days coming up.</p>
      ) : (
        <ul className="divide-y divide-line text-sm">
          {closures.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 py-2">
              <span><span className="font-medium">{fullDate(c.date)}</span>{c.reason && <span className="ml-3 text-smoke">{c.reason}</span>}</span>
              <Button variant="ghost" size="sm" disabled={remove.pending} aria-label={`Remove ${fullDate(c.date)}`} onClick={() => remove.run(c.id)}><Trash2 className="size-4" aria-hidden /></Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={onSubmit} noValidate className="mt-5 flex flex-wrap items-start gap-3 border-t border-line pt-5">
        <Field label="Date" htmlFor="closure-date" error={add.fieldErrors.date}>
          <Input {...fieldAria("closure-date", add.fieldErrors.date)} type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className="w-40!" />
        </Field>
        <Field label="Reason (optional)" htmlFor="closure-reason" error={add.fieldErrors.reason} className="min-w-48 flex-1">
          <Input {...fieldAria("closure-reason", add.fieldErrors.reason)} value={reason} maxLength={200} placeholder="Thanksgiving" onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Button type="submit" disabled={add.pending} className="mt-6.5">Add closed day</Button>
      </form>
    </Card>
  );
}
