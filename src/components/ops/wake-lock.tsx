"use client";
import { useEffect } from "react";

/** Keeps a wall screen from going to sleep (where the browser supports it). */
export function WakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    let gone = false;
    const take = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        lock = await navigator.wakeLock?.request("screen");
        if (gone) void lock?.release();
      } catch {
        /* battery saver or unsupported */
      }
    };
    void take();
    document.addEventListener("visibilitychange", take);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", take);
      void lock?.release();
    };
  }, []);
  return null;
}
