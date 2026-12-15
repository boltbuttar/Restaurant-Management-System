"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { ShoppingBag, Minus, Plus, X } from "lucide-react";
import { formatCents } from "@/domain/money";
import { bagCount, useBag, type BagLine } from "./cart-store";

/** Header button + slide-over bag (native <dialog>: focus trap, Esc, inert page for free). */
export function BagButton() {
  const { lines } = useBag();
  const count = bagCount(lines);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        id="bag-button"
        type="button"
        onClick={() => {
          dialog.current?.showModal();
          setOpen(true);
        }}
        className="relative inline-flex h-11 items-center gap-2 rounded-full bg-char px-4 text-sm font-medium text-bone transition-colors hover:bg-ember"
        aria-label={`Bag, ${count} item${count === 1 ? "" : "s"}`}
      >
        <ShoppingBag className="size-4" aria-hidden />
        <span className="tabular" aria-hidden>{count}</span>
      </button>
      <dialog
        ref={dialog}
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === dialog.current && dialog.current.close()}
        aria-labelledby="bag-title"
        className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-md bg-bone p-0 text-char backdrop:bg-char/40 open:flex open:flex-col"
      >
        {open && <BagContents lines={lines} onClose={() => dialog.current?.close()} />}
      </dialog>
    </>
  );
}

function BagContents({ lines, onClose }: { lines: BagLine[]; onClose: () => void }) {
  const estimate = lines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);
  return (
    <>
      <div className="flex items-center justify-between border-b border-ash px-6 py-5">
        <h2 id="bag-title" className="font-display text-3xl">Your bag</h2>
        <button type="button" onClick={onClose} className="rounded-full p-2 hover:bg-ash/60" aria-label="Close bag">
          <X className="size-5" aria-hidden />
        </button>
      </div>
      {lines.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
          <p className="text-smoke">Your bag is empty.</p>
          <Link href="/menu" onClick={onClose} className="rounded-full bg-ember px-6 py-3 font-medium text-white hover:bg-ember-dark">
            Browse the menu
          </Link>
        </div>
      ) : (
        <>
          <ul className="flex-1 divide-y divide-ash overflow-y-auto px-6">
            {lines.map((l) => (
              <BagRow key={l.key} line={l} />
            ))}
          </ul>
          <div className="border-t border-ash px-6 py-5">
            <div className="flex justify-between text-lg">
              <span>Subtotal</span>
              <span className="tabular">{formatCents(estimate)}</span>
            </div>
            <p className="mt-1 text-sm text-smoke">Tax and tip are added at checkout.</p>
            <Link
              href="/checkout"
              onClick={onClose}
              className="mt-4 flex h-12 items-center justify-center rounded-full bg-ember font-medium text-white hover:bg-ember-dark"
            >
              Checkout
            </Link>
          </div>
        </>
      )}
    </>
  );
}

/** `lineTotalCents` (from the server quote) overrides the bag's snapshot price when known. */
export function BagRow({ line, compact = false, lineTotalCents }: { line: BagLine; compact?: boolean; lineTotalCents?: number }) {
  const { bag } = useBag();
  return (
    <li className="flex gap-4 py-4">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{line.name}</p>
        {line.optionNames.length > 0 && <p className="text-sm text-smoke">{line.optionNames.join(", ")}</p>}
        {line.notes && <p className="text-sm text-smoke italic">“{line.notes}”</p>}
        {!compact && (
          <div className="mt-2 flex items-center gap-1">
            <button
              type="button"
              className="rounded-full border border-ash p-1.5 hover:border-char"
              onClick={() => bag.setQuantity(line.key, line.quantity - 1)}
              aria-label={line.quantity === 1 ? `Remove ${line.name}` : `One fewer ${line.name}`}
            >
              <Minus className="size-3.5" aria-hidden />
            </button>
            <span className="tabular w-8 text-center" aria-live="polite">{line.quantity}</span>
            <button
              type="button"
              className="rounded-full border border-ash p-1.5 hover:border-char"
              onClick={() => bag.setQuantity(line.key, line.quantity + 1)}
              aria-label={`One more ${line.name}`}
            >
              <Plus className="size-3.5" aria-hidden />
            </button>
          </div>
        )}
      </div>
      <p className="tabular shrink-0">{formatCents(lineTotalCents ?? line.unitPriceCents * line.quantity)}</p>
    </li>
  );
}
