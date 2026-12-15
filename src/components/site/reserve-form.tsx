"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field, fieldAria } from "@/components/ui";
import { formatDay, guests } from "@/domain/availability";
import { formatClock } from "@/domain/hours";
import { createReservation } from "@/server/actions/reserve";
import { SlotPicker, type BookingConfig, type Choice } from "./slot-picker";
import { TablePicker, type PickedTable } from "./table-picker";

const input = "block h-12 w-full rounded-xl border border-ash bg-paper px-4 aria-[invalid=true]:border-danger";

export function ReserveForm({ config }: { config: BookingConfig }) {
  const router = useRouter();
  const [choice, setChoice] = useState<Choice>({ party: 2, date: null, at: null });
  const [table, setTable] = useState<PickedTable | null>(null);
  const [contact, setContact] = useState({ name: "", email: "", phone: "", notes: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const needsApproval = choice.party > config.rules.autoConfirmMaxParty;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!choice.at) {
      setErrors({ at: "Choose a time first." });
      return;
    }
    const at = choice.at;
    startTransition(async () => {
      const r = await createReservation({ party: choice.party, at, tableId: table?.id ?? null, ...contact }).catch(() => null);
      if (r?.ok) {
        router.push(`/reservation/${r.data.token}`);
        return;
      }
      setErrors(r?.fieldErrors ?? {});
      setFailure(r?.fieldErrors?.table ? null : r?.error ?? "We couldn't reach the restaurant's system. Check your connection and try again.");
      if (r?.fieldErrors?.at) setChoice({ ...choice, at: null });
      if (r?.fieldErrors?.table) {
        setTable(null);
        document.getElementById("table")?.scrollIntoView({ block: "start" });
      }
    });
  }

  const field = (k: keyof typeof contact) => ({
    value: contact[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setContact({ ...contact, [k]: e.target.value }),
  });

  return (
    <form onSubmit={submit} noValidate className="grid gap-12 lg:grid-cols-[1fr_24rem]">
      <div className="min-w-0 space-y-10">
        <SlotPicker
          config={config}
          value={choice}
          error={errors.at}
          onChange={(c) => {
            setChoice(c);
            setTable(null); // another time or party size: other tables
            setErrors({});
            setFailure(null);
          }}
        />
        {choice.at && (
          <div id="table" className="scroll-mt-24">
            <TablePicker at={choice.at} party={choice.party} value={table} error={errors.table} onChange={(t) => { setTable(t); setErrors({}); }} />
          </div>
        )}
      </div>

      <div className="h-fit space-y-4 rounded-3xl bg-paper p-6 lg:sticky lg:top-24">
        <h2 className="font-display text-2xl">Your details</h2>
        <p aria-live="polite" className="border-y border-ash py-3">
          {choice.at ? (
            <>
              <strong>{formatDay(new Date(choice.at), config.timeZone)}, {formatClock(new Date(choice.at), config.timeZone)}</strong>
              <br />{guests(choice.party)}{table && `, table ${table.label} (${table.area})`}
            </>
          ) : (
            <span className="text-smoke">Pick a time to continue.</span>
          )}
        </p>
        <Field label="Name" htmlFor="name" error={errors.name}>
          <input {...fieldAria("name", errors.name)} {...field("name")} className={input} autoComplete="name" required maxLength={100} />
        </Field>
        <Field label="Email" htmlFor="email" error={errors.email} hint="We send your confirmation here.">
          <input {...fieldAria("email", errors.email, true)} {...field("email")} type="email" className={input} autoComplete="email" required maxLength={254} />
        </Field>
        <Field label="Phone" htmlFor="phone" error={errors.phone} hint="Only used if there's a question about your table.">
          <input {...fieldAria("phone", errors.phone, true)} {...field("phone")} type="tel" className={input} autoComplete="tel-national" required maxLength={30} />
        </Field>
        <Field label="Anything we should know? (optional)" htmlFor="notes" error={errors.notes}>
          <input {...fieldAria("notes", errors.notes)} {...field("notes")} className={input} maxLength={500} placeholder="Allergies, high chair, a birthday…" />
        </Field>
        {needsApproval && <p className="rounded-xl bg-bone p-3 text-sm">We confirm groups over {config.rules.autoConfirmMaxParty} by hand. We&apos;ll hold a table and email you once it&apos;s confirmed.</p>}
        {failure && <p role="alert" className="text-sm text-danger">{failure}</p>}
        <button type="submit" disabled={pending} className="flex h-14 w-full items-center justify-center rounded-full bg-ember text-lg font-medium text-white hover:bg-ember-dark disabled:bg-smoke">
          {pending ? "Booking…" : needsApproval ? "Request this table" : "Book this table"}
        </button>
        <p className="text-center text-xs text-smoke">Free to book. Change or cancel any time from your email.</p>
      </div>
    </form>
  );
}
