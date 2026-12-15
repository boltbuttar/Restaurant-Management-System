"use client";
/**
 * Bags live in localStorage (no account, no server session), shared across
 * tabs through the "storage" event. They store only choices plus a display
 * snapshot; prices that count come from the server.
 *
 * There is one bag for pickup orders, and a separate one per table or visit,
 * so a pickup bag never ends up on a table's bill. <BagScope> picks the bag
 * for everything inside it.
 */
import { createContext, useContext, useSyncExternalStore } from "react";
import { MAX_CART_LINES, MAX_LINE_QUANTITY } from "@/domain/cart";

export type BagLine = {
  key: string;
  itemId: string;
  optionIds: string[];
  quantity: number;
  notes: string;
  /** Display snapshot from when it was added (re-priced at checkout). */
  name: string;
  slug: string;
  optionNames: string[];
  unitPriceCents: number;
};

const EVENT = "lumen:bag";
const EMPTY: BagLine[] = [];

/** Same item + same options + same note = one line with a higher quantity. */
const lineKey = (itemId: string, optionIds: string[], notes: string) => `${itemId}|${[...optionIds].sort().join(",")}|${notes.trim()}`;

function createBag(storageKey: string) {
  let cache: { raw: string | null; lines: BagLine[] } = { raw: null, lines: EMPTY };

  function read(): BagLine[] {
    if (typeof window === "undefined") return EMPTY;
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(storageKey);
    } catch {
      return EMPTY; // storage blocked (private mode etc.)
    }
    if (raw === cache.raw) return cache.lines;
    let lines: BagLine[] = EMPTY;
    try {
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) lines = parsed.filter((l) => l && typeof l.itemId === "string" && Number.isInteger(l.quantity));
    } catch {
      lines = EMPTY;
    }
    cache = { raw, lines };
    return lines;
  }

  function write(lines: BagLine[]) {
    try {
      if (lines.length) window.localStorage.setItem(storageKey, JSON.stringify(lines));
      else window.localStorage.removeItem(storageKey);
    } catch {
      /* ignore quota / private mode */
    }
    window.dispatchEvent(new Event(EVENT));
  }

  return {
    read,
    subscribe(cb: () => void) {
      const onStorage = (e: StorageEvent) => e.key === storageKey && cb();
      window.addEventListener("storage", onStorage);
      window.addEventListener(EVENT, cb);
      return () => {
        window.removeEventListener("storage", onStorage);
        window.removeEventListener(EVENT, cb);
      };
    },
    add(line: Omit<BagLine, "key">) {
      const lines = read();
      const key = lineKey(line.itemId, line.optionIds, line.notes);
      if (lines.some((l) => l.key === key)) {
        write(lines.map((l) => (l.key === key ? { ...l, quantity: Math.min(MAX_LINE_QUANTITY, l.quantity + line.quantity) } : l)));
      } else if (lines.length < MAX_CART_LINES) {
        write([...lines, { ...line, key }]);
      }
    },
    setQuantity(key: string, quantity: number) {
      const q = Math.max(0, Math.min(MAX_LINE_QUANTITY, Math.round(quantity)));
      write(q === 0 ? read().filter((l) => l.key !== key) : read().map((l) => (l.key === key ? { ...l, quantity: q } : l)));
    },
    clear: () => write([]),
  };
}
type Bag = ReturnType<typeof createBag>;

const bags = new Map<string, Bag>();
function bagFor(scope: string): Bag {
  let b = bags.get(scope);
  if (!b) bags.set(scope, (b = createBag(scope === "pickup" ? "lumen.bag.v1" : `lumen.bag.v1.${scope}`)));
  return b;
}

const Scope = createContext("pickup");
export const BagScope = Scope.Provider;

/** The bag for this part of the page: its lines, and how to change them. */
export function useBag(): { lines: BagLine[]; bag: Bag } {
  const bag = bagFor(useContext(Scope));
  return { bag, lines: useSyncExternalStore(bag.subscribe, bag.read, () => EMPTY) };
}

export const bagCount = (lines: readonly BagLine[]) => lines.reduce((n, l) => n + l.quantity, 0);

/** What the server needs to price the bag. */
export const bagInput = (lines: readonly BagLine[]) =>
  lines.map((l) => ({ itemId: l.itemId, optionIds: l.optionIds, quantity: l.quantity, notes: l.notes || undefined }));
