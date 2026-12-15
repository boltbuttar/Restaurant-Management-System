"use client";
/**
 * What's about to be ordered for a table: lines, note, how to pay, total.
 * Used by guests at the table, for pre-orders, and by staff taking an order.
 */
import { useEffect, useMemo, useState, useTransition } from "react";
import { TIP_PRESETS, type TipChoice } from "@/domain/cart";
import { formatCents } from "@/domain/money";
import type { OrderSource } from "@/lib/validation/dine-in";
import { orderAtTable, quoteAtTable, type TableOrderPlaced, type TableQuote } from "@/server/actions/dine-in";
import { BagRow } from "./bag";
import { CardPayment } from "./card-payment";
import { bagInput, useBag } from "./cart-store";
import { Choice } from "./choice";

const input = "block h-12 w-full rounded-xl border border-ash bg-paper px-4";

export function OrderSheet({ source, stripeKey = null, submitLabel, askName = false, empty, onPlaced }: {
  source: OrderSource;
  /** Set to offer "Pay now by card". */
  stripeKey?: string | null;
  submitLabel: string;
  askName?: boolean;
  empty: string;
  onPlaced: (order: TableOrderPlaced, paymentIntentId?: string) => void;
}) {
  const { lines, bag } = useBag();
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [method, setMethod] = useState<"card" | "counter">("counter");
  const [tipMode, setTipMode] = useState("18");
  const [quote, setQuote] = useState<{ data: TableQuote | null; error: string | null }>({ data: null, error: null });
  const [attempt, setAttempt] = useState(0); // asks for a fresh quote after "prices changed"
  const [error, setError] = useState<string | null>(null);
  const [payment, setPayment] = useState<TableOrderPlaced | null>(null);
  const [pending, startTransition] = useTransition();

  const tip: TipChoice = useMemo(() => (method === "card" && tipMode !== "0" ? { kind: "percent", percent: Number(tipMode) } : { kind: "none" }), [method, tipMode]);
  const items = useMemo(() => bagInput(lines), [lines]);
  const where = JSON.stringify(source); // stable across renders

  useEffect(() => {
    if (!items.length || payment) return;
    let stale = false;
    const t = setTimeout(async () => {
      const r = await quoteAtTable({ source: JSON.parse(where) as OrderSource, lines: items, tip }).catch(() => null);
      if (stale) return;
      setQuote(r?.ok ? { data: r.data, error: r.message ?? null } : { data: null, error: r?.error ?? "Check your connection and try again." });
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [items, tip, where, attempt, payment]);

  if (payment?.clientSecret && stripeKey && source.kind === "table") {
    return (
      <div className="px-6 py-5">
        <h3 className="font-display text-2xl">Pay <span className="font-sans">{formatCents(payment.totalCents)}</span></h3>
        <p className="mt-1 text-smoke">Order #{payment.orderNumber} goes to the kitchen as soon as the payment succeeds.</p>
        <CardPayment
          stripeKey={stripeKey}
          clientSecret={payment.clientSecret}
          totalCents={payment.totalCents}
          returnPath={`/t/${source.qr}?order=${payment.token}`}
          onPaid={(id) => {
            bag.clear();
            onPlaced(payment, id);
          }}
        />
      </div>
    );
  }
  if (!lines.length) return <p className="px-6 py-12 text-center text-smoke">{empty}</p>;

  const totals = quote.data?.totals;
  const lineErrors = quote.data?.lineErrors ?? [];
  const serverLines = quote.data && !lineErrors.length && quote.data.lines.length === lines.length ? quote.data.lines : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!totals || lineErrors.length || pending) return;
    setError(null);
    startTransition(async () => {
      const r = await orderAtTable({ source, lines: items, tip, name, notes, paymentMethod: method, expectedTotalCents: totals.totalCents }).catch(() => null);
      if (!r?.ok) {
        setError(r?.error ?? "Check your connection. Your order was not confirmed, so please check the list before sending it again.");
        if (r?.fieldErrors?.total) {
          setQuote({ data: null, error: null });
          setAttempt((n) => n + 1);
        }
        return;
      }
      if (r.data.clientSecret) return setPayment(r.data);
      bag.clear();
      setNotes("");
      onPlaced(r.data);
    });
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto px-6">
        <ul className="divide-y divide-ash">
          {lines.map((l, i) => <BagRow key={l.key} line={l} lineTotalCents={serverLines?.[i]?.lineTotalCents} />)}
        </ul>
        {lineErrors.length > 0 && (
          <ul role="alert" className="mb-3 space-y-1 rounded-xl bg-ember/10 p-3 text-sm text-ember-dark">
            {lineErrors.map((e, i) => <li key={i}>{e.message}</li>)}
          </ul>
        )}
        <div className="space-y-4 border-t border-ash py-4">
          {askName && (
            <label className="block text-sm">Your name (optional, helps us bring it to the right person)
              <input className={`${input} mt-1.5 text-base`} maxLength={100} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
          )}
          <label className="block text-sm">Note for the kitchen (optional)
            <input className={`${input} mt-1.5 text-base`} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          {stripeKey && (
            <fieldset>
              <legend className="text-sm">Payment</legend>
              <div className="mt-1.5 flex flex-wrap gap-2">
                <Choice small name="pay" checked={method === "counter"} onChange={() => setMethod("counter")}>Pay at the end</Choice>
                <Choice small name="pay" checked={method === "card"} onChange={() => setMethod("card")}>Pay now by card</Choice>
              </div>
            </fieldset>
          )}
          {method === "card" && (
            <fieldset>
              <legend className="text-sm">Tip for the team</legend>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {[...TIP_PRESETS.map(String), "0"].map((v) => <Choice key={v} small name="tip" checked={tipMode === v} onChange={() => setTipMode(v)}>{v === "0" ? "No tip" : `${v}%`}</Choice>)}
              </div>
            </fieldset>
          )}
        </div>
      </div>
      <div className="border-t border-ash px-6 py-4">
        {totals ? (
          <dl className="tabular space-y-0.5 text-sm text-char/80" aria-live="polite">
            <Row label="Subtotal" cents={totals.subtotalCents} />
            {totals.serviceChargeCents > 0 && <Row label="Service charge" cents={totals.serviceChargeCents} />}
            <Row label="Tax" cents={totals.taxCents} />
            {totals.tipCents > 0 && <Row label="Tip" cents={totals.tipCents} />}
            <div className="flex justify-between pt-1 text-lg font-semibold text-char"><dt>Total</dt><dd>{formatCents(totals.totalCents)}</dd></div>
          </dl>
        ) : <p className="text-sm text-smoke">{quote.error ?? "Calculating…"}</p>}
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
        <button type="submit" disabled={pending || !totals || lineErrors.length > 0} className="mt-3 flex h-14 w-full items-center justify-center bg-char text-lg font-medium text-cream hover:bg-ember disabled:bg-smoke">
          {pending ? "Sending…" : method === "card" ? "Continue to payment" : submitLabel}
        </button>
      </div>
    </form>
  );
}

const Row = ({ label, cents }: { label: string; cents: number }) => <div className="flex justify-between"><dt>{label}</dt><dd>{formatCents(cents)}</dd></div>;
