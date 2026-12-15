/**
 * Cart pricing: the single function that turns "what the guest picked" into
 * priced lines and totals. The browser uses it for a live preview; the server
 * runs it again on fresh database rows before creating the order, and only
 * the server's result is ever charged.
 *
 * Tax rule (configurable per location via tax_rate_bps): items are taxed
 * unless tax_exempt; a mandatory service charge is taxed too (as in Texas and
 * most US states). Tips are never taxed and are computed on the pre-tax
 * subtotal. All rounding is half-up, once per order (not per line).
 */
import { basePriceAt, validateSelection, type ModifierGroup, type PricedItem, type SelectionError } from "./pricing";
import { isWindowActive, type DailyWindow } from "./schedule";
import { formatCents } from "./money";

export const MAX_LINE_QUANTITY = 50;
export const MAX_CART_LINES = 50;
export const TIP_PRESETS = [15, 18, 20] as const;

export type CartLineInput = { itemId: string; optionIds: string[]; quantity: number; notes?: string };

export type TipChoice = { kind: "none" } | { kind: "percent"; percent: number } | { kind: "amount"; cents: number };

export type CartMenuItem = PricedItem & {
  id: string;
  name: string;
  taxExempt: boolean;
  prepStation: string;
  modifierGroups: ModifierGroup[];
  /** Category is hidden, or outside its daily window -> not orderable. */
  categoryActive: boolean;
  categoryWindow: DailyWindow | null;
};

export type PricedLine = {
  itemId: string;
  name: string;
  quantity: number;
  notes: string;
  unitPriceCents: number;
  lineTotalCents: number;
  taxExempt: boolean;
  prepStation: string;
  modifiers: { group: string; name: string; price_delta_cents: number }[];
  /** True when a happy-hour style price was applied. */
  specialPrice: boolean;
};

export type Totals = {
  subtotalCents: number;
  serviceChargeCents: number;
  taxCents: number;
  tipCents: number;
  totalCents: number;
};

export type CartError = { line: number; message: string };

export type PriceCartInput = {
  lines: readonly CartLineInput[];
  items: ReadonlyMap<string, CartMenuItem>;
  /** Prices use the time the order is placed... */
  now: Date;
  /** ...while category windows (breakfast etc.) use the pickup time. */
  pickupAt: Date;
  timeZone: string;
  taxRateBps: number;
  serviceChargeBps: number;
  tip: TipChoice;
};

export type PriceCartResult =
  | { ok: true; lines: PricedLine[]; totals: Totals }
  | { ok: false; errors: CartError[]; lines: PricedLine[]; totals: Totals };

/** Rates may have hundredths of a basis point (8.875% = 887.5), so multiply as whole numbers: no rounding drift. */
const pct = (cents: number, bps: number) => Math.round((cents * Math.round(bps * 100)) / 1_000_000);

export function computeTotals(
  lines: readonly Pick<PricedLine, "lineTotalCents" | "taxExempt">[],
  taxRateBps: number,
  serviceChargeBps: number,
  tip: TipChoice,
): Totals {
  const subtotalCents = lines.reduce((s, l) => s + l.lineTotalCents, 0);
  const taxable = lines.filter((l) => !l.taxExempt).reduce((s, l) => s + l.lineTotalCents, 0);
  const serviceChargeCents = pct(subtotalCents, serviceChargeBps);
  const taxCents = pct(taxable + serviceChargeCents, taxRateBps);
  const tipCents =
    tip.kind === "percent" ? Math.round((subtotalCents * tip.percent) / 100) : tip.kind === "amount" ? tip.cents : 0;
  return {
    subtotalCents,
    serviceChargeCents,
    taxCents,
    tipCents,
    totalCents: subtotalCents + serviceChargeCents + taxCents + tipCents,
  };
}

function describeError(e: SelectionError, item: CartMenuItem): string {
  const group = (id: string) => item.modifierGroups.find((g) => g.id === id)?.name ?? "an option";
  switch (e.code) {
    case "item_unavailable":
      return `${item.name} is sold out right now.`;
    case "unknown_option":
    case "duplicate_option":
      return `${item.name} has a choice that's no longer on the menu. Please remove it and add it again.`;
    case "option_unavailable":
      return `A choice on ${item.name} is sold out. Please pick another.`;
    case "too_few":
      return `Choose ${e.min === 1 ? "an option" : `at least ${e.min}`} for ${group(e.groupId)} on ${item.name}.`;
    case "too_many":
      return `Choose at most ${e.max} for ${group(e.groupId)} on ${item.name}.`;
  }
}

export function priceCart(input: PriceCartInput): PriceCartResult {
  const errors: CartError[] = [];
  const lines: PricedLine[] = [];

  if (input.lines.length === 0) errors.push({ line: -1, message: "Your bag is empty." });
  if (input.lines.length > MAX_CART_LINES) errors.push({ line: -1, message: `Orders are limited to ${MAX_CART_LINES} lines.` });

  input.lines.forEach((line, index) => {
    const item = input.items.get(line.itemId);
    if (!item) {
      errors.push({ line: index, message: "An item in your bag is no longer on the menu." });
      return;
    }
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > MAX_LINE_QUANTITY) {
      errors.push({ line: index, message: `Quantity for ${item.name} must be 1–${MAX_LINE_QUANTITY}.` });
      return;
    }
    const inWindow = !item.categoryWindow || isWindowActive(item.categoryWindow, input.pickupAt, input.timeZone);
    if (!item.categoryActive || !inWindow) {
      errors.push({ line: index, message: `${item.name} isn't served at that time.` });
      return;
    }
    const selectionErrors = validateSelection(item, line.optionIds);
    if (selectionErrors.length) {
      for (const e of selectionErrors) errors.push({ line: index, message: describeError(e, item) });
      return;
    }

    const base = basePriceAt(item, input.now, input.timeZone);
    const chosen = new Set(line.optionIds);
    const modifiers: PricedLine["modifiers"] = [];
    // Keep the menu's group/option order (not click order) on the ticket.
    for (const g of item.modifierGroups)
      for (const o of g.options)
        if (chosen.has(o.id)) modifiers.push({ group: g.name, name: o.name, price_delta_cents: o.priceDeltaCents });
    const unit = Math.max(0, base.priceCents + modifiers.reduce((s, m) => s + m.price_delta_cents, 0));
    lines.push({
      itemId: item.id,
      name: item.name,
      quantity: line.quantity,
      notes: (line.notes ?? "").trim().slice(0, 200),
      unitPriceCents: unit,
      lineTotalCents: unit * line.quantity,
      taxExempt: item.taxExempt,
      prepStation: item.prepStation,
      modifiers,
      specialPrice: base.scheduleId !== null,
    });
  });

  const totals = computeTotals(lines, input.taxRateBps, input.serviceChargeBps, input.tip);
  if (input.tip.kind === "amount" && (!Number.isInteger(input.tip.cents) || input.tip.cents < 0)) {
    errors.push({ line: -1, message: "Tip must be a positive amount." });
  } else if (totals.tipCents > Math.max(totals.subtotalCents, 2_000)) {
    errors.push({ line: -1, message: `Tips are capped at ${formatCents(Math.max(totals.subtotalCents, 2_000))} online.` });
  } else if (input.tip.kind === "percent" && (input.tip.percent < 0 || input.tip.percent > 100)) {
    errors.push({ line: -1, message: "Tip percentage must be 0–100." });
  }

  return errors.length ? { ok: false, errors, lines, totals } : { ok: true, lines, totals };
}
