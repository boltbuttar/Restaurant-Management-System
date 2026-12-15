import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Check } from "lucide-react";
import { LiveRefresh } from "@/components/ops/live-refresh";
import { formatSlot } from "@/domain/hours";
import { formatCents } from "@/domain/money";
import { formatUsPhone } from "@/lib/format";
import { getTrackedOrder, syncPaymentFromReturn, trackingTopic, type TrackedOrder } from "@/server/tracking";

export const metadata: Metadata = {
  title: "Your order",
  robots: { index: false, follow: false },
  referrer: "no-referrer", // the URL is the guest's access token
};

const STEPS = [
  { key: "received", label: "Order received" },
  { key: "preparing", label: "In the kitchen" },
  { key: "ready", label: "Ready for pickup" },
  { key: "picked_up", label: "Picked up" },
] as const;

function stepIndex(status: TrackedOrder["status"]) {
  switch (status) {
    case "received":
    case "accepted":
      return 0;
    case "preparing":
      return 1;
    case "ready":
      return 2;
    default:
      return 3;
  }
}

export default function TrackPage(props: PageProps<"/order/track/[token]">) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-2xl px-5 py-24"><div className="h-96 animate-pulse rounded-3xl bg-ash/50" /></div>}>
      <Tracking {...props} />
    </Suspense>
  );
}

async function Tracking({ params, searchParams }: PageProps<"/order/track/[token]">) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const pi = typeof sp.payment_intent === "string" ? sp.payment_intent : undefined;
  await syncPaymentFromReturn(token, pi);
  const o = await getTrackedOrder(token);
  if (!o) notFound();

  const tz = o.location.timezone;
  const created = new Date(o.created_at);
  const awaitingPayment = o.payment_method === "card" && (o.payment_status === "pending" || o.payment_status === "failed");
  const done = ["picked_up", "served", "cancelled"].includes(o.status);
  const current = stepIndex(o.status);

  return (
    <div className="mx-auto max-w-2xl px-5 py-12 sm:py-16">
      {!done && <LiveRefresh topic={trackingTopic(token)} />}
      <p className="text-lg text-smoke">{o.location.name}</p>
      <h1 className="mt-2 font-display text-5xl tracking-tight sm:text-6xl">Order <span className="font-sans font-light">#{o.order_number}</span></h1>

      <div role="status" aria-live="polite" className="mt-4 text-lg">
        {o.status === "cancelled" ? (
          <p className="text-danger">This order was cancelled.{o.payment_status === "failed" ? " Your card was not charged." : ""}</p>
        ) : awaitingPayment ? (
          <p className="text-warn">{o.payment_status === "failed" ? "Payment didn't go through. Your card was not charged." : "Confirming your payment…"}</p>
        ) : o.status === "ready" ? (
          <p className="font-medium text-ok">It&apos;s ready, {o.customer_first_name}! Come say hi at the counter.</p>
        ) : done ? (
          <p>Enjoy your meal, {o.customer_first_name}.</p>
        ) : (
          <p>
            Thanks, {o.customer_first_name}. Pickup{o.is_asap ? " ASAP, around" : ":"} <strong>{formatSlot(new Date(o.pickup_at), created, tz)}</strong>.
          </p>
        )}
      </div>

      {o.status !== "cancelled" && !awaitingPayment && (
        <ol className="mt-10 grid grid-cols-4 gap-2" aria-label="Order progress">
          {STEPS.map((s, i) => (
            <li key={s.key} aria-current={i === current ? "step" : undefined} className="text-center">
              <div className={`h-1.5 rounded-full ${i <= current ? "bg-ember" : "bg-ash"}`} />
              <div className={`mx-auto mt-3 flex size-8 items-center justify-center rounded-full border-2 ${i < current || (i === current && done) ? "border-ember bg-ember text-white" : i === current ? "border-ember" : "border-ash"}`}>
                {(i < current || (i === current && done)) && <Check className="size-4" aria-hidden />}
              </div>
              <p className={`mt-2 text-xs sm:text-sm ${i === current ? "font-medium" : "text-smoke"}`}>
                {s.label}<span className="sr-only">{i < current ? " (done)" : i === current ? " (current)" : ""}</span>
              </p>
            </li>
          ))}
        </ol>
      )}

      <section aria-labelledby="items" className="mt-12 bg-paper shadow-paper p-6">
        <h2 id="items" className="font-display text-2xl">Your order</h2>
        <ul className="mt-3 divide-y divide-ash">
          {o.items.map((i, n) => (
            <li key={n} className="flex justify-between gap-4 py-3">
              <div>
                <p>{i.quantity}× {i.name}</p>
                {i.modifiers.length > 0 && <p className="text-sm text-smoke">{i.modifiers.map((m) => m.name).join(", ")}</p>}
                {i.notes && <p className="text-sm text-smoke italic">“{i.notes}”</p>}
              </div>
              <span className="tabular">{formatCents(i.line_total_cents)}</span>
            </li>
          ))}
        </ul>
        <dl className="tabular mt-3 space-y-1 border-t border-ash pt-3 text-char/80">
          <Line label="Subtotal" cents={o.subtotal_cents} />
          {o.service_charge_cents > 0 && <Line label="Service charge" cents={o.service_charge_cents} />}
          <Line label="Tax" cents={o.tax_cents} />
          {o.tip_cents > 0 && <Line label="Tip" cents={o.tip_cents} />}
          <div className="flex justify-between pt-1 text-lg font-semibold text-char">
            <dt>{o.payment_status === "paid" ? "Paid" : o.payment_method === "counter" ? "Pay at the counter" : "Total"}</dt>
            <dd>{formatCents(o.total_cents)}</dd>
          </div>
        </dl>
      </section>

      <p className="mt-8 text-smoke">
        {o.location.address_line1}, {o.location.city}, {o.location.region} {o.location.postal_code}
        {o.location.phone && <> · <a className="text-ember underline-offset-4 hover:underline" href={`tel:${o.location.phone}`}>{formatUsPhone(o.location.phone)}</a></>}
      </p>
      <p className="mt-2 text-sm text-smoke">Bookmark this page to check on your order. Keep the link private.</p>
    </div>
  );
}

function Line({ label, cents }: { label: string; cents: number }) {
  return (
    <div className="flex justify-between">
      <dt>{label}</dt>
      <dd>{formatCents(cents)}</dd>
    </div>
  );
}
