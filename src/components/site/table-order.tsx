"use client";
/** The menu for guests at a table (or pre-ordering): browse, add, send. */
import { ClipboardList, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import type { OrderSource } from "@/lib/validation/dine-in";
import type { PublicCategory } from "@/server/public-menu";
import { BagScope, bagCount, useBag } from "./cart-store";
import { MenuBrowser } from "./menu-browser";
import { OrderSheet } from "./order-sheet";

type Props = {
  source: OrderSource;
  restaurant: string;
  /** "Table 4" */
  place: string;
  categories: PublicCategory[];
  timeZone: string;
  canOrder: boolean;
  stripeKey?: string | null;
  submitLabel: string;
  /** Said after an order went through. */
  sentMessage: string;
  /** Where to go after ordering; stays here when left out. */
  doneHref?: string;
  children: ReactNode;
};

export function TableOrder(props: Props) {
  // One bag per table code or reservation; the full token stays out of localStorage.
  const id = props.source.kind === "visit" ? props.source.id : props.source.kind === "table" ? props.source.qr : props.source.token;
  return <BagScope value={`${props.source.kind}.${id.slice(0, 8)}`}><Ordering {...props} /></BagScope>;
}

function Ordering({ source, restaurant, place, categories, timeZone, canOrder, stripeKey, submitLabel, sentMessage, doneHref, children }: Props) {
  const router = useRouter();
  const { lines } = useBag();
  const count = bagCount(lines);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const show = () => {
    setSent(null);
    setOpen(true);
    dialog.current?.showModal();
  };

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-char/10 bg-bone/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
          <p className="min-w-0 truncate font-display text-2xl tracking-tight">{restaurant}</p>
          <div className="flex shrink-0 items-center gap-3">
            <span className="font-medium">{place}</span>
            {canOrder && (
              <button id="bag-button" type="button" onClick={show} aria-label={`Your order, ${count} ${count === 1 ? "item" : "items"}`}
                className="inline-flex h-11 items-center gap-2 rounded-full bg-char px-4 text-sm font-medium text-bone hover:bg-ember">
                <ClipboardList className="size-4" aria-hidden /><span className="tabular" aria-hidden>{count}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="main" className={canOrder && count ? "pb-20" : undefined}>
        <div role="status">
          {sent !== null && canOrder && <p className="mx-auto mt-6 max-w-6xl px-5"><span className="block rounded-2xl bg-ok/10 px-5 py-4 font-medium text-ok">Order #{sent}: {sentMessage}</span></p>}
        </div>
        {children}
        <MenuBrowser categories={categories} timeZone={timeZone} orderingEnabled={canOrder} inPlace />
      </main>

      {canOrder && count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-ash bg-bone/95 p-3 backdrop-blur">
          <button type="button" onClick={show} className="mx-auto flex h-14 w-full max-w-md items-center justify-center rounded-full bg-ember text-lg font-medium text-white hover:bg-ember-dark">
            Review order ({count})
          </button>
        </div>
      )}

      <dialog ref={dialog} onClose={() => setOpen(false)} onClick={(e) => e.target === dialog.current && dialog.current.close()} aria-labelledby="order-title"
        className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-md bg-bone p-0 text-char backdrop:bg-char/40 open:flex open:flex-col">
        <div className="flex items-center justify-between border-b border-ash px-6 py-5">
          <h2 id="order-title" className="font-display text-3xl">Your order</h2>
          <button type="button" onClick={() => dialog.current?.close()} className="rounded-full p-2 hover:bg-ash/60" aria-label="Close"><X className="size-5" aria-hidden /></button>
        </div>
        {open && (
          <OrderSheet
            source={source}
            stripeKey={stripeKey}
            submitLabel={submitLabel}
            askName={source.kind === "table"}
            empty="Nothing here yet. Add something from the menu."
            onPlaced={(order, paymentIntentId) => {
              dialog.current?.close();
              if (doneHref) return router.push(doneHref);
              setSent(order.orderNumber);
              window.scrollTo({ top: 0 });
              // After a card payment the page confirms it with Stripe before showing the order.
              if (paymentIntentId && source.kind === "table") router.replace(`/t/${source.qr}?order=${order.token}&payment_intent=${encodeURIComponent(paymentIntentId)}`);
              else router.refresh();
            }}
          />
        )}
      </dialog>
    </>
  );
}
