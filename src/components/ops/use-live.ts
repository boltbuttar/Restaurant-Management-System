"use client";
/**
 * Live updates: a Supabase Realtime broadcast means "something changed",
 * and the caller refetches. Delivery isn't guaranteed, so we also refetch on
 * every (re)connect, when the tab becomes visible or the network returns,
 * and on a timer (fast while disconnected, slow as a safety net).
 */
import { useEffect, useEffectEvent, useState } from "react";
import { getBrowserClient } from "@/lib/supabase/browser";

export function useLive(topic: string, opts: { private: boolean; onChange: () => void }): boolean {
  const [live, setLive] = useState(false);
  const changed = useEffectEvent(opts.onChange);
  const isPrivate = opts.private;

  useEffect(() => {
    const supabase = getBrowserClient();
    let debounce: ReturnType<typeof setTimeout> | undefined;
    // One order change can send several messages; refetch once.
    const ping = () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => changed(), 150);
    };
    const channel = supabase.channel(topic, { config: { private: isPrivate } });
    let stopped = false;
    (async () => {
      if (isPrivate) await supabase.realtime.setAuth(); // staff JWT, checked by RLS on realtime.messages
      if (stopped) return;
      channel.on("broadcast", { event: "*" }, ping).subscribe((status) => {
        if (stopped) return;
        setLive(status === "SUBSCRIBED");
        if (status === "SUBSCRIBED") ping();
      });
    })();
    const wake = () => document.visibilityState === "visible" && ping();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", ping);
    return () => {
      stopped = true;
      clearTimeout(debounce);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", ping);
      void supabase.removeChannel(channel);
    };
  }, [topic, isPrivate]);

  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && changed(), live ? 60_000 : 10_000);
    return () => clearInterval(t);
  }, [live]);

  return live;
}
