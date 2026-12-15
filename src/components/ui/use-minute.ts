"use client";
import { useSyncExternalStore } from "react";

const subscribe = (cb: () => void) => {
  const t = setInterval(cb, 30_000);
  return () => clearInterval(t);
};

/** Current minute since the epoch, client-only (0 while prerendering and hydrating). */
export const useMinute = () => useSyncExternalStore(subscribe, () => Math.floor(Date.now() / 60_000), () => 0);
