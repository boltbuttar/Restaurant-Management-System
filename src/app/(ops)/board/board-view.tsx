"use client";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BackToAdmin } from "@/components/ops/back-to-admin";
import { LiveDot } from "@/components/ops/live-dot";
import { useLive } from "@/components/ops/use-live";
import type { PickupBoard } from "@/domain/kitchen";
import { getBrowserClient } from "@/lib/supabase/browser";

/** Counter TV: numbers slide from Preparing to Ready and pulse once. */
export function BoardView({ initial, locationId, name, staff }: { initial: PickupBoard; locationId: string; name: string; staff: boolean }) {
  const [board, setBoard] = useState(initial);
  const root = useRef<HTMLDivElement>(null);

  async function refetch() {
    const { data, error } = await getBrowserClient().rpc("get_pickup_board", { p_location: locationId });
    if (error || !data) return;
    const next = data as unknown as PickupBoard;
    if (JSON.stringify(next) === JSON.stringify(board)) return;
    const justReady = next.ready.filter((n) => !board.ready.includes(n));
    if (!window.matchMedia("(prefers-reduced-motion: no-preference)").matches) return setBoard(next);
    const [{ gsap }, { Flip }] = await Promise.all([import("gsap"), import("gsap/Flip")]);
    gsap.registerPlugin(Flip);
    const state = Flip.getState(root.current!.querySelectorAll("[data-flip-id]"));
    flushSync(() => setBoard(next));
    const cards = root.current!.querySelectorAll("[data-flip-id]");
    Flip.from(state, { targets: cards, duration: 0.7, ease: "power2.inOut", absolute: true });
    const fresh = justReady.map((n) => root.current!.querySelector(`[data-flip-id="${n}"] span`)).filter(Boolean);
    if (fresh.length) gsap.fromTo(fresh, { scale: 1 }, { scale: 1.12, duration: 0.35, yoyo: true, repeat: 5, delay: 0.7, ease: "power1.inOut" });
  }
  const live = useLive(`board:${locationId}`, { private: false, onChange: refetch });

  return (
    <div ref={root} className="flex min-h-dvh flex-col bg-char text-cream">
      <header className="flex items-center justify-between px-8 py-5">
        <h1 className="font-display text-4xl">{name}</h1>
        <div className="flex items-center gap-6">
          <LiveDot live={live} />
          {staff && <BackToAdmin />}
        </div>
      </header>
      <main id="main" className="grid flex-1 grid-cols-2">
        <Column title="Preparing" numbers={board.preparing} />
        <Column title="Ready" numbers={board.ready} ready />
      </main>
      <p className="sr-only" role="status">{board.ready.length ? `Ready: ${board.ready.join(", ")}` : "No orders ready"}</p>
    </div>
  );
}

function Column({ title, numbers, ready = false }: { title: string; numbers: number[]; ready?: boolean }) {
  return (
    <section aria-label={title} className={ready ? "bg-ember px-6 py-6 text-white sm:px-10" : "border-t border-cream/15 px-6 py-6 sm:px-10"}>
      <h2 className="text-3xl font-semibold sm:text-5xl">{title}</h2>
      <ul className="mt-8 flex flex-wrap gap-x-10 gap-y-6">
        {numbers.map((n) => (
          <li key={n} data-flip-id={n} className={`tabular leading-none font-bold ${ready ? "text-7xl sm:text-9xl" : "text-6xl text-cream/85 sm:text-8xl"}`}>
            <span className="inline-block">{n}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
