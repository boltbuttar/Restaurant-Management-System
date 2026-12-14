"use client";
/**
 * The bag lives in localStorage (no account, no server session), shared
 * across tabs through the "storage" event. It stores only choices plus a
 * display snapshot; prices shown at checkout come from the server.
 */
import { useSyncExternalStore } from "react";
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

const KEY = "lumen.bag.v1";
const EVENT = "lumen:bag";
const EMPTY: BagLine[] = [];
let cache: { raw: string | null; lines: BagLine[] } = { raw: null, lines: EMPTY };

function read(): BagLine[] {
  if (typeof window === "undefined") return EMPTY;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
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
    window.localStorage.setItem(KEY, JSON.stringify(lines));
  } catch {
    /* ignore quota / private mode */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  const onStorage = (e: StorageEvent) => e.key === KEY && cb();
  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(EVENT, cb);
  };
}

export function useBag(): BagLine[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

/** Same item + same options + same note = one line with a higher quantity. */
const lineKey = (itemId: string, optionIds: string[], notes: string) => `${itemId}|${[...optionIds].sort().join(",")}|${notes.trim()}`;

export const bag = {
  add(line: Omit<BagLine, "key">) {
    const lines = read();
    const key = lineKey(line.itemId, line.optionIds, line.notes);
    const existing = lines.find((l) => l.key === key);
    if (existing) {
      write(lines.map((l) => (l.key === key ? { ...l, quantity: Math.min(MAX_LINE_QUANTITY, l.quantity + line.quantity) } : l)));
    } else if (lines.length < MAX_CART_LINES) {
      write([...lines, { ...line, key }]);
    }
  },
  setQuantity(key: string, quantity: number) {
    const q = Math.max(0, Math.min(MAX_LINE_QUANTITY, Math.round(quantity)));
    write(q === 0 ? read().filter((l) => l.key !== key) : read().map((l) => (l.key === key ? { ...l, quantity: q } : l)));
  },
  remove(key: string) {
    write(read().filter((l) => l.key !== key));
  },
  clear() {
    write([]);
  },
};

export const bagCount = (lines: readonly BagLine[]) => lines.reduce((n, l) => n + l.quantity, 0);
