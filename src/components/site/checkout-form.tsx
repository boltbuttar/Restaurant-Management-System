"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { TIP_PRESETS, type TipChoice } from "@/domain/cart";
import { asapAvailable, formatSlot, pickupSlots, type HoursRow } from "@/domain/hours";
import { formatCents, parseDollarsToCents } from "@/domain/money";
import { Field, fieldAria, cn } from "@/components/ui";
import { placeOrder, quoteCart, type PlacedOrder, type QuoteResult } from "@/server/actions/checkout";
import { bag, useBag } from "./cart-store";
import { BagRow } from "./bag";

type Ordering = { enabled: boolean; leadMinutes: number; intervalMinutes: number; horizonHours: number };

let stripePromise: Promise<Stripe | null> | null = null;
const getStripe = (key: string) => (stripePromise ??= loadStripe(key));

// Current minute, client-only (pickup slots depend on "now").
const subscribeMinute = (cb: () => void) => {
  const t = setInterval(cb, 30_000);
  return () => clearInterval(t);
};
const currentMinute = () => Math.floor(Date.now() / 60_000);

const input = "block h-12 w-full rounded-xl border border-ash bg-paper px-4 aria-[invalid=true]:border-danger";

export function CheckoutForm({
  hours,
  closures,
  timeZone,
  ordering,
  stripeKey,
  restaurantName,
}: {
  hours: HoursRow[];
  closures: string[];
  timeZone: string;
  ordering: Ordering;
  stripeKey: string | null;
  restaurantName: string;
}) {
  const lines = useBag();
  const router = useRouter();
  const minute = useSyncExternalStore(subscribeMinute, currentMinute, () => 0);

  const [pickup, setPickup] = useState<string>("asap"); // "asap" | ISO
  const [paymentMethod, setPaymentMethod] = useState<"card" | "counter">(stripeKey ? "card" : "counter");
  const [tipMode, setTipMode] = useState<string>("18"); // "0" | preset | "custom"
  const [customTip, setCustomTip] = useState("");
  const [contact, setContact] = useState({ name: "", email: "", phone: "", notes: "", marketingOptIn: false });
  const [quote, setQuote] = useState<{ data: QuoteResult | null; error: string | null }>({ data: null, error: null });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [payment, setPayment] = useState<PlacedOrder | null>(null);
  const [pending, startTransition] = useTransition();

  const timing = useMemo(() => {
    if (minute === 0) return null;
    const o = { hours, closures: new Set(closures), now: new Date(minute * 60_000), timeZone, ...ordering };
    return { now: o.now, asap: asapAvailable(o), slots: pickupSlots(o) };
  }, [minute, hours, closures, timeZone, ordering]);

  // If ASAP isn't possible, fall back to the first slot; if the chosen slot expired, too.
  const effectivePickup = timing
    ? pickup === "asap"
      ? timing.asap ? "asap" : (timing.slots[0]?.toISOString() ?? "asap")
      : timing.slots.some((s) => s.toISOString() === pickup) ? pickup : (timing.asap ? "asap" : (timing.slots[0]?.toISOString() ?? "asap"))
    : pickup;
  const noTimes = timing !== null && !timing.asap && timing.slots.length === 0;

  const tip: TipChoice = useMemo(() => {
    if (paymentMethod !== "card" || tipMode === "0") return { kind: "none" };
    if (tipMode === "custom") {
      const cents = parseDollarsToCents(customTip || "0");
      return cents === null ? { kind: "none" } : { kind: "amount", cents };
    }
    return { kind: "percent", percent: Number(tipMode) };
  }, [paymentMethod, tipMode, customTip]);

  const cartLines = useMemo(() => lines.map((l) => ({ itemId: l.itemId, optionIds: l.optionIds, quantity: l.quantity, notes: l.notes || undefined })), [lines]);
  const pickupAt = effectivePickup === "asap" ? null : effectivePickup;

  // Server quote (authoritative totals), debounced on every change.
  useEffect(() => {
    if (!lines.length || noTimes || payment) return;
    let stale = false;
    const t = setTimeout(async () => {
      const r = await quoteCart({ lines: cartLines, tip, pickupAt });
      if (stale) return;
      setQuote(r.ok ? { data: r.data, error: r.message ?? null } : { data: null, error: r.error });
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [cartLines, tip, pickupAt, lines.length, noTimes, payment]);

  if (!lines.length && !payment) {
    return (
      <div className="py-20 text-center">
        <p className="text-lg text-smoke">Your bag is empty.</p>
        <Link href="/menu" className="mt-6 inline-flex h-12 items-center rounded-full bg-ember px-8 font-medium text-white hover:bg-ember-dark">Browse the menu</Link>
      </div>
    );
  }

  const totals = quote.data?.totals;
  // Server-priced lines line up 1:1 with the bag only when every line priced.
  const serverLines = quote.data && !quote.data.lineErrors.length && quote.data.lines.length === lines.length ? quote.data.lines : null;
  const lineErrors = quote.data?.lineErrors ?? [];

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    setFieldErrors({});
    if (!totals || lineErrors.length || quote.error) {
      setSubmitError(quote.error ?? "Please fix the items in your bag first.");
      return;
    }
    startTransition(async () => {
      const r = await placeOrder({
        lines: cartLines,
        tip,
        pickupAt,
        ...contact,
        paymentMethod,
        expectedTotalCents: totals.totalCents,
      });
      if (!r.ok) {
        setSubmitError(r.error);
        setFieldErrors(r.fieldErrors ?? {});
        if (r.fieldErrors?.total) setQuote({ data: null, error: null }); // forces a re-quote
        return;
      }
      if (r.data.clientSecret) {
        setPayment(r.data);
      } else {
        bag.clear();
        router.push(`/order/track/${r.data.token}?placed=1`);
      }
    });
  }

  if (payment?.clientSecret && stripeKey) {
    return (
      <div className="mx-auto max-w-lg">
        <h2 className="font-display text-3xl">Pay {formatCents(payment.totalCents)}</h2>
        <p className="mt-2 text-smoke">Order #{payment.orderNumber} is reserved. It goes to the kitchen as soon as payment succeeds.</p>
        <Elements
          stripe={getStripe(stripeKey)}
          options={{
            clientSecret: payment.clientSecret,
            appearance: {
              theme: "stripe",
              variables: { colorPrimary: "#B8431E", colorBackground: "#ffffff", colorText: "#1A1714", borderRadius: "12px", fontFamily: "system-ui, sans-serif" },
            },
          }}
        >
          <PayStep order={payment} />
        </Elements>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-10 lg:grid-cols-[1fr_24rem]">
      <div className="space-y-10">
        <Section title="Pickup time">
          {noTimes ? (
            <p role="alert" className="text-ember">We&apos;re not taking online orders for the next {ordering.horizonHours} hours. Please check our hours or call us.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Choice name="pickup" checked={effectivePickup === "asap"} disabled={!timing?.asap} onChange={() => setPickup("asap")}>
                ASAP <span className="text-smoke">(~{ordering.leadMinutes} min)</span>
              </Choice>
              <label className="flex items-center gap-2">
                <span className="sr-only">Pickup time</span>
                <select
                  className="h-12 rounded-xl border border-ash bg-paper px-4"
                  value={effectivePickup === "asap" ? "" : effectivePickup}
                  onChange={(e) => setPickup(e.target.value || "asap")}
                >
                  <option value="">Schedule for later…</option>
                  {timing?.slots.map((s) => (
                    <option key={s.toISOString()} value={s.toISOString()}>{formatSlot(s, timing.now, timeZone)}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </Section>

        <Section title="Your details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="name" error={fieldErrors.name}>
              <input {...fieldAria("name", fieldErrors.name)} className={input} autoComplete="name" required maxLength={100} value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} />
            </Field>
            <Field label="Email" htmlFor="email" error={fieldErrors.email} hint="For your receipt and order updates.">
              <input {...fieldAria("email", fieldErrors.email, true)} type="email" className={input} autoComplete="email" required maxLength={254} value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} />
            </Field>
            <Field label="Phone (optional)" htmlFor="phone" error={fieldErrors.phone}>
              <input {...fieldAria("phone", fieldErrors.phone)} type="tel" inputMode="tel" className={input} autoComplete="tel-national" maxLength={30} value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} />
            </Field>
            <Field label="Note for the kitchen (optional)" htmlFor="notes" error={fieldErrors.notes}>
              <input {...fieldAria("notes", fieldErrors.notes)} className={input} maxLength={500} value={contact.notes} onChange={(e) => setContact({ ...contact, notes: e.target.value })} />
            </Field>
          </div>
          <label className="mt-4 flex items-center gap-3 text-sm">
            <input type="checkbox" className="size-4 accent-ember" checked={contact.marketingOptIn} onChange={(e) => setContact({ ...contact, marketingOptIn: e.target.checked })} />
            Email me about specials and events from {restaurantName}. (Optional)
          </label>
        </Section>

        <Section title="Payment">
          <div className="flex flex-wrap gap-3">
            {stripeKey && (
              <Choice name="pay" checked={paymentMethod === "card"} onChange={() => setPaymentMethod("card")}>Pay now by card</Choice>
            )}
            <Choice name="pay" checked={paymentMethod === "counter"} onChange={() => setPaymentMethod("counter")}>Pay at the counter</Choice>
          </div>
          {paymentMethod === "card" && (
            <fieldset className="mt-6">
              <legend className="font-medium">Add a tip for the team</legend>
              <div className="mt-3 flex flex-wrap gap-2">
                {[...TIP_PRESETS.map(String), "0", "custom"].map((v) => (
                  <Choice key={v} name="tip" small checked={tipMode === v} onChange={() => setTipMode(v)}>
                    {v === "0" ? "No tip" : v === "custom" ? "Custom" : `${v}%`}
                  </Choice>
                ))}
              </div>
              {tipMode === "custom" && (
                <label className="mt-3 flex w-40 items-center rounded-xl border border-ash bg-paper px-4">
                  <span aria-hidden className="text-smoke">$</span>
                  <span className="sr-only">Tip amount in dollars</span>
                  <input inputMode="decimal" className="h-12 w-full bg-transparent pl-1 outline-none" value={customTip} onChange={(e) => setCustomTip(e.target.value)} placeholder="0.00" />
                </label>
              )}
            </fieldset>
          )}
          {paymentMethod === "counter" && <p className="mt-4 text-smoke">Pay when you pick up. You can add a tip at the counter.</p>}
        </Section>
      </div>

      <aside aria-labelledby="summary" className="h-fit rounded-3xl bg-paper p-6 lg:sticky lg:top-24">
        <h2 id="summary" className="font-display text-2xl">Order summary</h2>
        <ul className="mt-2 divide-y divide-ash">
          {lines.map((l, i) => (
            <BagRow key={l.key} line={l} lineTotalCents={serverLines?.[i]?.lineTotalCents} />
          ))}
        </ul>
        {lineErrors.length > 0 && (
          <ul role="alert" className="mt-3 space-y-1 rounded-xl bg-ember/10 p-3 text-sm text-ember-dark">
            {lineErrors.map((e, i) => <li key={i}>{e.message}</li>)}
          </ul>
        )}
        <dl className="mt-4 space-y-1 border-t border-ash pt-4 tabular" aria-live="polite">
          {totals ? (
            <>
              <Row label="Subtotal" cents={totals.subtotalCents} />
              {totals.serviceChargeCents > 0 && <Row label="Service charge" cents={totals.serviceChargeCents} />}
              <Row label="Tax" cents={totals.taxCents} />
              {paymentMethod === "card" && <Row label="Tip" cents={totals.tipCents} />}
              <div className="flex justify-between pt-2 text-lg font-semibold"><dt>Total</dt><dd>{formatCents(totals.totalCents)}</dd></div>
            </>
          ) : (
            <p className="text-sm text-smoke">{quote.error ?? "Calculating…"}</p>
          )}
        </dl>
        {quote.data?.lines.some((l) => l.specialPrice) && <p className="mt-2 text-sm text-ember">Happy hour prices applied.</p>}
        {submitError && <p role="alert" className="mt-4 text-sm text-danger">{submitError}</p>}
        <button
          type="submit"
          disabled={pending || !totals || noTimes || lineErrors.length > 0}
          className="mt-6 flex h-14 w-full items-center justify-center rounded-full bg-ember text-lg font-medium text-white hover:bg-ember-dark disabled:bg-smoke"
        >
          {pending ? "Placing order…" : paymentMethod === "card" ? "Continue to payment" : "Place order"}
        </button>
        <p className="mt-3 text-center text-xs text-smoke">
          {paymentMethod === "card" ? "Card details are handled securely by Stripe." : "Nothing is charged online."}
        </p>
      </aside>
    </form>
  );
}

function PayStep({ order }: { order: PlacedOrder }) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    setError(null);
    const returnUrl = `${window.location.origin}/order/track/${order.token}`;
    const result = await stripe.confirmPayment({ elements, confirmParams: { return_url: returnUrl }, redirect: "if_required" });
    if (result.error) {
      setError(result.error.message ?? "Payment failed. Please try another card.");
      setBusy(false);
      return;
    }
    bag.clear();
    router.push(`/order/track/${order.token}?payment_intent=${encodeURIComponent(result.paymentIntent.id)}`);
  }

  return (
    <form onSubmit={pay} className="mt-6 space-y-6">
      <PaymentElement options={{ layout: "tabs" }} />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <button type="submit" disabled={!stripe || busy} className="flex h-14 w-full items-center justify-center rounded-full bg-ember text-lg font-medium text-white hover:bg-ember-dark disabled:bg-smoke">
        {busy ? "Processing…" : `Pay ${formatCents(order.totalCents)}`}
      </button>
    </form>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-4 font-display text-2xl">{title}</h2>
      {children}
    </section>
  );
}

function Choice({ name, checked, disabled, onChange, small, children }: { name: string; checked: boolean; disabled?: boolean; onChange: () => void; small?: boolean; children: React.ReactNode }) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-full border px-5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ember",
        small ? "h-10 text-sm" : "h-12",
        checked ? "border-char bg-char text-bone" : "border-ash bg-paper hover:border-char",
        disabled && "cursor-not-allowed opacity-40",
      )}
    >
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} className="sr-only" />
      {children}
    </label>
  );
}

function Row({ label, cents }: { label: string; cents: number }) {
  return (
    <div className="flex justify-between text-char/80">
      <dt>{label}</dt>
      <dd>{formatCents(cents)}</dd>
    </div>
  );
}
