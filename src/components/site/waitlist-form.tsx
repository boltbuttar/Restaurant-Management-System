"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field, fieldAria } from "@/components/ui";
import { useMinute } from "@/components/ui/use-minute";
import { isOpenAt, type HoursRow } from "@/domain/hours";
import { joinWaitlist } from "@/server/actions/waitlist";

const input = "block h-12 w-full rounded-xl border border-ash bg-paper px-4 aria-[invalid=true]:border-danger";

export function WaitlistForm({ hours, closures, timeZone }: { hours: HoursRow[]; closures: string[]; timeZone: string }) {
  const router = useRouter();
  const minute = useMinute();
  const [form, setForm] = useState({ name: "", party: "2", phone: "", email: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value }) });

  if (minute > 0 && !isOpenAt(hours, new Set(closures), new Date(minute * 60_000), timeZone)) {
    return <p className="rounded-3xl bg-paper p-6 text-lg">We&apos;re closed right now, so there&apos;s no line. See you when we open.</p>;
  }
  return (
    <form
      noValidate
      className="max-w-md space-y-4 rounded-3xl bg-paper p-6"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const r = await joinWaitlist(form).catch(() => null);
          if (r?.ok) return router.push(`/waitlist/${r.data.token}`);
          setErrors(r?.fieldErrors ?? {});
          setFailure(r?.fieldErrors ? null : (r?.error ?? "Check your connection and try again."));
        });
      }}
    >
      <Field label="Name" htmlFor="name" error={errors.name}><input {...fieldAria("name", errors.name)} {...field("name")} className={input} autoComplete="name" maxLength={100} /></Field>
      <Field label="Guests" htmlFor="party" error={errors.party}><input {...fieldAria("party", errors.party)} {...field("party")} className={input} type="number" inputMode="numeric" min={1} max={60} /></Field>
      <Field label="Mobile phone" htmlFor="phone" error={errors.phone}><input {...fieldAria("phone", errors.phone)} {...field("phone")} className={input} type="tel" autoComplete="tel-national" maxLength={30} /></Field>
      <Field label="Email (optional)" htmlFor="email" error={errors.email} hint="We'll also email you when your table is ready."><input {...fieldAria("email", errors.email, true)} {...field("email")} className={input} type="email" autoComplete="email" maxLength={254} /></Field>
      {failure && <p role="alert" className="text-danger">{failure}</p>}
      <button type="submit" disabled={pending} className="h-14 w-full rounded-full bg-ember text-lg font-medium text-white hover:bg-ember-dark disabled:bg-smoke">{pending ? "Joining…" : "Join the waitlist"}</button>
    </form>
  );
}
