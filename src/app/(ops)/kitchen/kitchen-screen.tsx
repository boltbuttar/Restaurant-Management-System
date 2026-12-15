"use client";
/**
 * Kitchen display. Built for a wall tablet: 56px+ buttons, large type, no
 * hover-only controls. New tickets chime until someone accepts them.
 */
import { Bell, BellOff, Check, Maximize, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { LiveDot } from "@/components/ops/live-dot";
import { useLive } from "@/components/ops/use-live";
import { cn } from "@/components/ui";
import { useAction } from "@/components/ui/use-action";
import { formatSlot } from "@/domain/hours";
import type { KitchenItem, KitchenOrder } from "@/domain/kitchen";
import { PREP_STATIONS, tagLabel } from "@/domain/menu-tags";
import { canAdvance, canRecall, formatElapsed, nextStatus, ticketTiming, type Timing } from "@/domain/order-state";
import { getBrowserClient } from "@/lib/supabase/browser";
import { advanceOrder, setItemStatus } from "@/server/actions/orders";
import type { StaffRole } from "@/types/database";

type Settings = { timeZone: string; leadMinutes: number; lateMinutes: number };

const subscribeSecond = (cb: () => void) => {
  const t = setInterval(cb, 1000);
  return () => clearInterval(t);
};
const currentSecond = () => Math.floor(Date.now() / 1000);

export function KitchenScreen({ initial, locationId, role, settings }: { initial: KitchenOrder[]; locationId: string; role: StaffRole; settings: Settings }) {
  const [orders, setOrders] = useState(initial);
  const [stale, setStale] = useState(false);
  const [station, setStation] = useState("all");
  const [sound, setSound] = useState(false);
  const second = useSyncExternalStore(subscribeSecond, currentSecond, () => 0);
  const request = useRef(0);

  async function refetch() {
    const n = ++request.current;
    const { data, error } = await getBrowserClient().rpc("get_kitchen_orders", { p_location: locationId });
    if (n !== request.current) return; // a newer request is on its way
    setStale(Boolean(error));
    if (!error) setOrders((data ?? []) as unknown as KitchenOrder[]);
  }
  const live = useLive(`ops:${locationId}`, { private: true, onChange: refetch });

  const now = new Date(second * 1000);
  const tickets = orders
    .map((o) => ({ o, t: ticketTiming(o, now, settings), items: station === "all" ? o.items : o.items.filter((i) => i.prep_station === station) }))
    .filter((x) => x.items.length > 0);
  const later = tickets.filter((x) => x.t.scheduledLater && x.o.status !== "preparing" && x.o.status !== "ready");
  const due = tickets.filter((x) => !later.includes(x));
  const columns = [
    { title: "New", tickets: due.filter((x) => x.o.status === "received" || x.o.status === "accepted") },
    { title: "Preparing", tickets: due.filter((x) => x.o.status === "preparing") },
    { title: "Ready", tickets: due.filter((x) => x.o.status === "ready") },
  ];
  const waiting = second > 0 && due.some((x) => x.o.status === "received");
  const stations = PREP_STATIONS.filter((s) => orders.some((o) => o.items.some((i) => i.prep_station === s)));
  useChime(sound && waiting);

  // No clock on the server: render the frame, then the tickets on the client.
  return (
    <div className="flex min-h-dvh flex-col bg-char text-bone">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-bone/15 px-5 py-3">
        <h1 className="font-display text-2xl">Kitchen</h1>
        <LiveDot live={live && !stale} />
        <div role="group" aria-label="Station" className="flex flex-wrap gap-2">
          {["all", ...stations].map((s) => (
            <button key={s} type="button" aria-pressed={station === s} onClick={() => setStation(s)}
              className="h-12 rounded-full border border-bone/25 px-5 text-base aria-pressed:border-bone aria-pressed:bg-bone aria-pressed:text-char">
              {s === "all" ? "All stations" : tagLabel(s)}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button type="button" aria-pressed={sound} onClick={() => { setSound(!sound); if (!sound) chime(); }}
            className="inline-flex h-12 items-center gap-2 rounded-full border border-bone/25 px-5">
            {sound ? <Bell className="size-5" aria-hidden /> : <BellOff className="size-5" aria-hidden />} Sound {sound ? "on" : "off"}
          </button>
          <button type="button" onClick={() => document.documentElement.requestFullscreen?.()} aria-label="Full screen" className="flex size-12 items-center justify-center rounded-full border border-bone/25">
            <Maximize className="size-5" aria-hidden />
          </button>
          <Link href="/admin/orders" className="inline-flex h-12 items-center rounded-full border border-bone/25 px-5">Admin</Link>
        </div>
      </header>

      {stale && <p role="alert" className="bg-amber-300 px-5 py-3 text-lg font-medium text-char">Can&apos;t reach the server. These tickets may be out of date; retrying…</p>}

      {second > 0 && (
        <main id="main" className="grid flex-1 content-start gap-5 p-5 md:grid-cols-3">
          {columns.map((c) => (
            <section key={c.title} aria-label={c.title}>
              <h2 className="mb-3 flex items-baseline justify-between text-xl font-semibold">
                {c.title} <span className="tabular text-bone/60">{c.tickets.length}</span>
              </h2>
              <ul className="space-y-4">
                {c.tickets.map((x) => (
                  <Ticket key={x.o.id} order={x.o} items={x.items} timing={x.t} role={role} allStations={station === "all"} settings={settings} now={now} onDone={refetch} />
                ))}
              </ul>
              {c.tickets.length === 0 && <p className="rounded-2xl border border-dashed border-bone/20 p-6 text-center text-bone/60">Nothing here</p>}
            </section>
          ))}
        </main>
      )}

      {second > 0 && later.length > 0 && (
        <details className="border-t border-bone/15 px-5 py-4">
          <summary className="cursor-pointer text-lg font-medium">Scheduled for later ({later.length})</summary>
          <ul className="mt-3 grid gap-2 md:grid-cols-3">
            {later.map(({ o, items }) => (
              <li key={o.id} className="rounded-xl bg-bone/10 p-4">
                <p className="text-lg font-semibold">#{o.order_number} · {formatSlot(new Date(o.pickup_at), now, settings.timeZone)}{o.is_held && " · cook when seated"}</p>
                <p className="text-bone/75">{items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}</p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

const LEVEL = {
  ok: { bar: "bg-bone text-char", label: "" },
  soon: { bar: "bg-amber-300 text-char", label: "Hurry" },
  late: { bar: "bg-red-700 text-white", label: "Late" },
};

function Ticket({ order: o, items, timing, role, allStations, settings, now, onDone }: {
  order: KitchenOrder; items: KitchenItem[]; timing: Timing; role: StaffRole; allStations: boolean; settings: Settings; now: Date; onDone: () => Promise<void>;
}) {
  const advance = useAction(advanceOrder);
  const item = useAction(setItemStatus);
  const busy = advance.pending || item.pending;
  const ready = o.status === "ready";
  const level = ready ? LEVEL.ok : LEVEL[timing.level];
  const to = nextStatus(o);
  const allItemsReady = o.items.every((i) => i.kitchen_status === "ready");
  // From one station's view, finish the whole order only when every item is done.
  const showAdvance = canAdvance(o, role) && (o.status !== "preparing" || allStations || allItemsReady);
  const canBump = (role === "chef" || role === "owner" || role === "manager") && (o.status === "accepted" || o.status === "preparing");
  const label = { accepted: "Accept", preparing: "Start", ready: "Order ready", picked_up: "Picked up", served: "Served" }[to as "accepted"];

  const move = async (status: "accepted" | "preparing" | "ready" | "picked_up" | "served") => {
    await advance.run(o.id, status);
    await onDone();
  };

  return (
    <li className="ticket-in overflow-hidden rounded-2xl bg-paper text-char">
      <div className={cn("flex items-center justify-between gap-3 px-4 py-3", level.bar)}>
        <h3 className="text-3xl font-bold tabular">#{o.order_number}</h3>
        <p className="text-right">
          {!ready && (
            <span className="text-2xl font-semibold tabular">
              {level.label && <span className="mr-2 text-base uppercase">{level.label}</span>}
              {formatElapsed(timing.elapsedSeconds)}
            </span>
          )}
          <span className="block text-sm">
            {o.table_label
              ? <><strong className="text-xl">{o.table_label}</strong>{o.customer_name !== o.table_label && ` · ${o.customer_name.split(" ")[0]}`}</>
              : <>{o.is_asap ? "ASAP" : formatSlot(new Date(o.pickup_at), now, settings.timeZone)} · {o.customer_name.split(" ")[0]}</>}
          </span>
        </p>
      </div>
      {o.notes && <p className="border-b border-line bg-amber-100 px-4 py-2 text-lg font-medium">Note: {o.notes}</p>}
      <ul className="divide-y divide-line">
        {items.map((i) => {
          const done = i.kitchen_status === "ready";
          const body = (
            <>
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg border-2", done ? "border-ok bg-ok text-white" : "border-ash", !canBump && !done && "hidden")}>
                {done && <Check className="size-5" aria-hidden />}
              </span>
              <span className={cn("min-w-0", done && "opacity-50")}>
                <span className={cn("block text-[1.4rem] leading-tight font-semibold", done && "line-through")}>{i.quantity}× {i.name}</span>
                {i.modifiers.length > 0 && <span className="block text-lg">{i.modifiers.map((m) => m.name).join(", ")}</span>}
                {i.notes && <span className="block text-lg font-semibold text-ember">“{i.notes}”</span>}
              </span>
            </>
          );
          return (
            <li key={i.id}>
              {canBump ? (
                <button type="button" aria-pressed={done} disabled={busy} className="flex min-h-14 w-full items-start gap-3 px-4 py-3 text-left"
                  onClick={async () => { await item.run(i.id, done ? "queued" : "ready"); await onDone(); }}>
                  {body}
                  <span className="sr-only">{done ? "Done. Tap to undo." : "Tap when done."}</span>
                </button>
              ) : (
                <div className="flex min-h-14 items-start gap-3 px-4 py-3">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      {(showAdvance || canRecall(o, role)) && (
        <div className="flex gap-2 p-3">
          {canRecall(o, role) && (
            <button type="button" disabled={busy} onClick={() => move("preparing")} className="inline-flex h-16 flex-1 items-center justify-center gap-2 rounded-xl border-2 border-char text-xl font-semibold disabled:opacity-50">
              <RotateCcw className="size-5" aria-hidden /> Recall
            </button>
          )}
          {showAdvance && (
            <button type="button" disabled={busy} onClick={() => move(to as "accepted")} className={cn("h-16 flex-1 rounded-xl text-xl font-semibold text-white disabled:opacity-50", to === "accepted" ? "bg-ember" : "bg-char", to === "ready" && "bg-ok")}>
              {label}
            </button>
          )}
        </div>
      )}
      {ready && o.type === "pickup" && o.payment_status === "unpaid" && <p className="px-4 pb-3 text-lg font-medium text-ember">Payment due at the counter</p>}
    </li>
  );
}

// ------------------------------------------------------------------- sound
let audio: AudioContext | undefined;
/** Two-tone chime, synthesized (no audio file). Needs one tap first: browsers block autoplay. */
function chime() {
  audio ??= new AudioContext();
  void audio.resume();
  [880, 1174].forEach((hz, i) => {
    const at = audio!.currentTime + i * 0.18;
    const osc = audio!.createOscillator();
    const gain = audio!.createGain();
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    osc.connect(gain).connect(audio!.destination);
    osc.start(at);
    osc.stop(at + 0.55);
  });
}

function useChime(active: boolean) {
  const ring = useEffectEvent(chime);
  useEffect(() => {
    if (!active) return;
    ring();
    const t = setInterval(() => ring(), 10_000);
    return () => clearInterval(t);
  }, [active]);
}
