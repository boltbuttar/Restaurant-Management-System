"use client";
import { useId, useRef, useState } from "react";
import { Minus, Plus, X } from "lucide-react";
import { MAX_LINE_QUANTITY } from "@/domain/cart";
import { tagLabel } from "@/domain/menu-tags";
import { formatCents } from "@/domain/money";
import { basePriceAt, validateSelection } from "@/domain/pricing";
import type { PublicItem } from "@/server/public-menu";
import { useBag } from "./cart-store";
import { MenuImage } from "./menu-image";
import { flyToBag } from "./motion";

/**
 * Configure-and-add sheet. Uses the same validateSelection() as the server,
 * so the guest sees "choose a size" here instead of at checkout.
 */
export function ItemDialog({
  item,
  timeZone,
  dialogRef,
  onClose,
  addLabel = "Add to bag",
}: {
  item: PublicItem;
  timeZone: string;
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  onClose: () => void;
  addLabel?: string;
}) {
  const { bag } = useBag();
  const titleId = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<string[]>(() =>
    // Preselect the first available option of required single-choice groups ("Size: Regular").
    item.modifierGroups.flatMap((g) => (g.minSelect === 1 && g.maxSelect === 1 ? (g.options.find((o) => o.isAvailable)?.id ?? []) : [])),
  );
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  // Price preview uses the time the sheet was opened (the server re-prices at checkout).
  const [openedAt] = useState(() => new Date());

  const base = basePriceAt(item, openedAt, timeZone);
  const chosen = new Set(selected);
  const unit = Math.max(
    0,
    base.priceCents + item.modifierGroups.flatMap((g) => g.options).filter((o) => chosen.has(o.id)).reduce((s, o) => s + o.priceDeltaCents, 0),
  );
  const errors = validateSelection(item, selected);
  const groupError = (groupId: string) => errors.find((e) => "groupId" in e && e.groupId === groupId);

  function toggle(groupId: string, optionId: string, single: boolean) {
    const group = item.modifierGroups.find((g) => g.id === groupId)!;
    const inGroup = new Set(group.options.map((o) => o.id));
    setSelected((prev) => {
      if (single) return [...prev.filter((id) => !inGroup.has(id)), optionId];
      if (prev.includes(optionId)) return prev.filter((id) => id !== optionId);
      if (prev.filter((id) => inGroup.has(id)).length >= group.maxSelect) return prev; // at max
      return [...prev, optionId];
    });
  }

  function add() {
    if (errors.length) {
      setShowErrors(true);
      return;
    }
    const optionNames = item.modifierGroups.flatMap((g) => g.options).filter((o) => chosen.has(o.id)).map((o) => o.name);
    bag.add({ itemId: item.id, optionIds: selected, quantity, notes: notes.trim(), name: item.name, slug: item.slug, optionNames, unitPriceCents: unit });
    void flyToBag(addButton.current);
    dialogRef.current?.close();
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => e.target === dialogRef.current && dialogRef.current.close()}
      aria-labelledby={titleId}
      className="m-auto max-h-[92dvh] w-[min(100%-1.5rem,40rem)] overflow-hidden rounded-3xl bg-bone p-0 text-char backdrop:bg-char/50 open:flex open:flex-col"
    >
      <div className={item.imagePath ? "relative shrink-0" : "relative h-14 shrink-0"}>
        {item.imagePath && <MenuImage path={item.imagePath} alt={item.imageAlt} name={item.name} sizes="640px" className="aspect-[16/9] w-full" />}
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="absolute top-3 right-3 rounded-full bg-bone/90 p-2 hover:bg-bone"
          aria-label="Close"
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-6 pt-5 pb-4">
        <h2 id={titleId} className="font-display text-3xl leading-tight">{item.name}</h2>
        {item.description && <p className="mt-2 text-smoke">{item.description}</p>}
        <ItemFacts item={item} />

        {item.modifierGroups.map((g) => {
          const single = g.maxSelect === 1;
          const err = showErrors ? groupError(g.id) : undefined;
          const rule = g.minSelect === 0 ? (single ? "Optional" : `Up to ${g.maxSelect}`) :
            g.minSelect === g.maxSelect ? `Choose ${g.minSelect}` : `Choose ${g.minSelect}–${g.maxSelect}`;
          return (
            <fieldset key={g.id} className="mt-6" aria-describedby={err ? `${g.id}-err` : undefined}>
              <legend className="flex w-full items-baseline justify-between">
                <span className="font-medium">{g.name}</span>
                <span className={err ? "text-sm font-medium text-ember" : "text-sm text-smoke"}>{rule}{g.minSelect > 0 && " · Required"}</span>
              </legend>
              {err && <p id={`${g.id}-err`} className="mt-1 text-sm text-ember">Please make a choice.</p>}
              <div className="mt-2 divide-y divide-ash rounded-2xl border border-ash bg-paper">
                {g.options.map((o) => (
                  <label key={o.id} className={`flex min-h-12 items-center gap-3 px-4 py-2 ${o.isAvailable ? "cursor-pointer" : "opacity-50"}`}>
                    <input
                      type={single ? "radio" : "checkbox"}
                      name={g.id}
                      checked={chosen.has(o.id)}
                      disabled={!o.isAvailable}
                      onChange={() => toggle(g.id, o.id, single)}
                      className="size-4 accent-ember"
                    />
                    <span className="flex-1">{o.name}{!o.isAvailable && " (sold out)"}</span>
                    {o.priceDeltaCents !== 0 && (
                      <span className="tabular text-sm text-smoke">
                        {o.priceDeltaCents > 0 ? "+" : "−"}{formatCents(Math.abs(o.priceDeltaCents))}
                      </span>
                    )}
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}

        <label className="mt-6 block">
          <span className="font-medium">Special requests</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value.slice(0, 200))}
            rows={2}
            placeholder="No onions, sauce on the side…"
            className="mt-2 block w-full rounded-2xl border border-ash bg-paper px-4 py-3"
          />
        </label>
      </div>
      <div className="flex shrink-0 items-center gap-3 border-t border-ash px-6 py-4">
        <div className="flex items-center gap-1" role="group" aria-label="Quantity">
          <button type="button" className="rounded-full border border-ash p-2 hover:border-char disabled:opacity-40" onClick={() => setQuantity((q) => q - 1)} disabled={quantity <= 1} aria-label="Decrease quantity">
            <Minus className="size-4" aria-hidden />
          </button>
          <span className="tabular w-8 text-center" aria-live="polite">{quantity}</span>
          <button type="button" className="rounded-full border border-ash p-2 hover:border-char disabled:opacity-40" onClick={() => setQuantity((q) => q + 1)} disabled={quantity >= MAX_LINE_QUANTITY} aria-label="Increase quantity">
            <Plus className="size-4" aria-hidden />
          </button>
        </div>
        <button
          ref={addButton}
          type="button"
          onClick={add}
          disabled={!item.isAvailable}
          className="flex h-12 flex-1 items-center justify-between rounded-full bg-ember px-6 font-medium text-white hover:bg-ember-dark disabled:bg-smoke"
        >
          <span>{item.isAvailable ? addLabel : "Sold out"}</span>
          <span className="tabular">{formatCents(unit * quantity)}</span>
        </button>
      </div>
    </dialog>
  );
}

export function ItemFacts({ item }: { item: Pick<PublicItem, "dietaryTags" | "allergens" | "calories"> }) {
  if (!item.dietaryTags.length && !item.allergens.length && item.calories === null) return null;
  return (
    <div className="mt-3 space-y-1 text-sm">
      {item.dietaryTags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Dietary">
          {item.dietaryTags.map((t) => (
            <li key={t} className="rounded-full border border-char/15 px-2.5 py-0.5">{tagLabel(t)}</li>
          ))}
        </ul>
      )}
      <p className="text-smoke">
        {item.calories !== null && <>{item.calories} cal</>}
        {item.calories !== null && item.allergens.length > 0 && " · "}
        {item.allergens.length > 0 && <>Contains: {item.allergens.map(tagLabel).join(", ")}</>}
      </p>
    </div>
  );
}
