/**
 * Item pricing: base price, time-based overrides and modifier selections.
 * Used by the admin preview now and by cart + checkout in Phase 2 (where the
 * server always recomputes from database rows, never trusting the client).
 */
import { isWindowActive, type DailyWindow } from "./schedule";

export type ModifierOption = { id: string; name: string; priceDeltaCents: number; isAvailable: boolean };
export type ModifierGroup = { id: string; name: string; minSelect: number; maxSelect: number; options: ModifierOption[] };
export type SchedulePrice = DailyWindow & { scheduleId: string; isActive: boolean; priceCents: number };

export type PricedItem = {
  priceCents: number;
  isAvailable: boolean;
  modifierGroups: ModifierGroup[];
  schedulePrices: SchedulePrice[];
};

/**
 * Base unit price at `at`: the lowest active schedule override, else the
 * regular price. (Lowest wins so overlapping promos never raise a price.)
 */
export function basePriceAt(item: Pick<PricedItem, "priceCents" | "schedulePrices">, at: Date, timeZone: string) {
  const active = item.schedulePrices.filter((s) => s.isActive && isWindowActive(s, at, timeZone));
  if (active.length === 0) return { priceCents: item.priceCents, scheduleId: null as string | null };
  const best = active.reduce((a, b) => (b.priceCents < a.priceCents ? b : a));
  return { priceCents: Math.min(best.priceCents, item.priceCents), scheduleId: best.scheduleId };
}

export type SelectionError =
  | { code: "item_unavailable" }
  | { code: "unknown_option"; optionId: string }
  | { code: "duplicate_option"; optionId: string }
  | { code: "option_unavailable"; optionId: string }
  | { code: "too_few"; groupId: string; min: number }
  | { code: "too_many"; groupId: string; max: number };

/**
 * Validate a set of selected option ids against the item's groups.
 * Each option may be chosen once ("2x burger" is line quantity, not a
 * repeated option), so duplicates are rejected.
 */
export function validateSelection(item: PricedItem, selectedOptionIds: readonly string[]): SelectionError[] {
  const errors: SelectionError[] = [];
  if (!item.isAvailable) errors.push({ code: "item_unavailable" });

  const byId = new Map<string, { group: ModifierGroup; option: ModifierOption }>();
  for (const group of item.modifierGroups) for (const option of group.options) byId.set(option.id, { group, option });

  const seen = new Set<string>();
  const perGroup = new Map<string, number>();
  for (const id of selectedOptionIds) {
    if (seen.has(id)) {
      errors.push({ code: "duplicate_option", optionId: id });
      continue;
    }
    seen.add(id);
    const hit = byId.get(id);
    if (!hit) {
      errors.push({ code: "unknown_option", optionId: id });
      continue;
    }
    if (!hit.option.isAvailable) errors.push({ code: "option_unavailable", optionId: id });
    perGroup.set(hit.group.id, (perGroup.get(hit.group.id) ?? 0) + 1);
  }
  for (const group of item.modifierGroups) {
    const n = perGroup.get(group.id) ?? 0;
    if (n < group.minSelect) errors.push({ code: "too_few", groupId: group.id, min: group.minSelect });
    if (n > group.maxSelect) errors.push({ code: "too_many", groupId: group.id, max: group.maxSelect });
  }
  return errors;
}

/** Unit price (cents) for one configured item. Throws on an invalid selection. */
export function unitPriceCents(item: PricedItem, selectedOptionIds: readonly string[], at: Date, timeZone: string) {
  const errors = validateSelection(item, selectedOptionIds);
  if (errors.length) throw new PricingError(errors);
  const base = basePriceAt(item, at, timeZone).priceCents;
  const deltas = new Set(selectedOptionIds);
  let total = base;
  for (const g of item.modifierGroups) for (const o of g.options) if (deltas.has(o.id)) total += o.priceDeltaCents;
  return Math.max(0, total);
}

export class PricingError extends Error {
  constructor(public readonly errors: SelectionError[]) {
    super(`Invalid selection: ${errors.map((e) => e.code).join(", ")}`);
    this.name = "PricingError";
  }
}
