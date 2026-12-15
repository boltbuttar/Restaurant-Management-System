"use client";
/**
 * "Choose your table": the restaurant's real floor plan drawn as a dining
 * room. The tables, their places and sizes come from Admin -> Floor -> Edit
 * layout. Free tables refresh every 30 seconds; booking checks the choice again.
 */
import { useEffect, useState } from "react";
import { cn } from "@/components/ui";
import type { TableChoice } from "@/domain/availability";
import { getFloorChoices } from "@/server/actions/reserve";

export type PickedTable = { id: string; label: string; area: string };

/** Photos of the demo restaurant's areas. Other areas simply show without one. */
const AREA_PHOTOS: Record<string, string> = { "Main room": "/rooms/main-room.webp", Patio: "/rooms/patio.webp" };

const NO = { taken: "booked at this time", small: "too small for your party", large: "kept for bigger parties" };
const seats = (t: TableChoice) => (t.min === t.max ? `seats ${t.max}` : `seats ${t.min} to ${t.max}`);

export function TablePicker({ at, party, value, onChange, error }: { at: string; party: number; value: PickedTable | null; onChange: (t: PickedTable | null) => void; error?: string }) {
  const key = `${at}:${party}`;
  const [result, setResult] = useState<{ key: string; tables: TableChoice[]; error: string | null } | null>(null);
  const [pickedArea, setPickedArea] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    const k = `${at}:${party}`;
    const load = async () => {
      const r = await getFloorChoices({ at, party }).catch(() => null);
      if (stale) return;
      if (r?.ok) setResult({ key: k, tables: r.data, error: null });
      // Keep the last good floor if a background refresh fails.
      else setResult((old) => (old?.key === k && !old.error ? old : { key: k, tables: [], error: r?.error ?? "We can't load the floor plan right now. You can still book, and we'll choose a table for you." }));
    };
    void load();
    const again = setInterval(() => document.visibilityState === "visible" && load(), 30_000);
    return () => {
      stale = true;
      clearInterval(again);
    };
    // A refused table means the floor on screen is out of date.
  }, [at, party, error]);

  const current = result?.key === key ? result : null;
  const areas = [...new Set(current?.tables.map((t) => t.area))].map((name) => ({ name, free: current!.tables.filter((t) => t.area === name && t.state === "free").length }));
  const area = areas.find((a) => a.name === pickedArea) ?? areas.find((a) => a.free > 0) ?? areas[0];
  const gone = value !== null && current !== null && !current.error && !current.tables.some((t) => t.id === value.id && t.state === "free");

  return (
    <fieldset className="min-w-0">
      <legend className="font-display text-2xl">Your table</legend>
      <p className="mt-2 text-smoke">Tap the table you&apos;d like, or let us pick a good one for you.</p>

      <label
        className={cn(
          "mt-4 inline-flex h-11 cursor-pointer items-center rounded-full border px-5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ember",
          value === null ? "border-char bg-char text-bone" : "border-ash bg-paper hover:border-char",
        )}
      >
        <input type="radio" name="table" className="sr-only" checked={value === null} onChange={() => onChange(null)} />
        Choose for me
      </label>

      {!current ? (
        <div role="status" className="mt-4 flex aspect-[4/3] items-center justify-center rounded-3xl bg-char text-ash motion-safe:animate-pulse">Setting the tables…</div>
      ) : current.error ? (
        <p role="status" className="mt-4 text-smoke">{current.error}</p>
      ) : area ? (
        <>
          {areas.length > 1 && (
            <div role="group" aria-label="Area" className="mt-4 grid grid-cols-2 gap-3">
              {areas.map((a) => (
                <button
                  key={a.name}
                  type="button"
                  aria-pressed={a.name === area.name}
                  onClick={() => setPickedArea(a.name)}
                  className={cn("relative flex h-28 items-end overflow-hidden rounded-2xl bg-char bg-cover bg-center p-4 text-left text-bone sm:h-40", a.name === area.name ? "ring-2 ring-ember ring-offset-2 ring-offset-bone" : "hover:ring-1 hover:ring-char")}
                  style={AREA_PHOTOS[a.name] ? { backgroundImage: `linear-gradient(to top, rgb(26 23 20 / 0.92), rgb(26 23 20 / 0.15) 75%), url(${AREA_PHOTOS[a.name]})` } : undefined}
                >
                  <span>
                    <span className="block font-display text-xl leading-tight sm:text-2xl">{a.name}</span>
                    <span className="text-sm">{a.free === 0 ? "No table for you then" : `${a.free} ${a.free === 1 ? "table" : "tables"} free`}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          <Room tables={current.tables.filter((t) => t.area === area.name)} area={area.name} value={value?.id ?? null} onPick={onChange} />
        </>
      ) : null}

      <p aria-live="polite" className="mt-3">
        {value && !gone && <><strong>Table {value.label}</strong>, {value.area}. It&apos;s yours once you book.</>}
      </p>
      {(error || gone) && <p role="alert" className="mt-1 text-sm text-danger">{error ?? "That table was just taken. Please choose another one."}</p>}
    </fieldset>
  );
}

function Room({ tables, area, value, onPick }: { tables: TableChoice[]; area: string; value: string | null; onPick: (t: PickedTable) => void }) {
  // Zoom in on this area, with one cell of floor around it.
  const x0 = Math.min(...tables.map((t) => t.x)) - 1;
  const y0 = Math.min(...tables.map((t) => t.y)) - 1;
  const cols = Math.max(...tables.map((t) => t.x + t.w)) + 1 - x0;
  const rows = Math.max(...tables.map((t) => t.y + t.h)) + 1 - y0;
  return (
    <div className="mt-4 overflow-hidden rounded-3xl bg-char text-bone">
      <div
        // Floorboards under a warm light.
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 50% 35%, rgb(224 113 77 / 0.2), transparent 65%), repeating-linear-gradient(90deg, rgb(245 241 234 / 0.05) 0 1px, transparent 1px 44px), linear-gradient(#2a211b, #1a1714)",
        }}
      >
        <div className="relative mx-auto" style={{ aspectRatio: `${cols} / ${rows}`, maxWidth: cols * 42 }}>
          {tables.map((t) => {
            const free = t.state === "free";
            const chosen = t.id === value && free;
            return (
              <label
                key={t.id}
                title={t.state === "free" ? `Table ${t.label}, ${seats(t)}` : `Table ${t.label}: ${NO[t.state]}`}
                className={cn(
                  "absolute rounded-xl has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-bone",
                  free ? "cursor-pointer motion-safe:transition-transform motion-safe:duration-200 motion-safe:hover:scale-105" : "cursor-not-allowed",
                  chosen && "motion-safe:scale-105",
                )}
                style={{ left: `${((t.x - x0) / cols) * 100}%`, top: `${((t.y - y0) / rows) * 100}%`, width: `${(t.w / cols) * 100}%`, height: `${(t.h / rows) * 100}%` }}
              >
                <input type="radio" name="table" className="sr-only" checked={chosen} disabled={!free} onChange={() => onPick({ id: t.id, label: t.label, area: t.area })} />
                <span className="sr-only">Table {t.label}, {area}, {seats(t)}{t.state !== "free" && ` (${NO[t.state]})`}</span>
                <TableArt table={t} look={chosen ? "chosen" : free ? "free" : "off"} />
              </label>
            );
          })}
        </div>
      </div>
      <ul aria-hidden className="flex flex-wrap gap-x-6 gap-y-2 border-t border-bone/15 px-5 py-3 text-sm text-ash">
        <li className="flex items-center gap-2"><span className="size-3 rounded-full bg-bone" />Free</li>
        <li className="flex items-center gap-2"><span className="size-3 rounded-full bg-ember-light" />Your table</li>
        <li className="flex items-center gap-2"><span className="size-3 rounded-full border border-dashed border-ash" />Booked or wrong size</li>
      </ul>
    </div>
  );
}

const LOOK = {
  free: { top: "#f5f1ea", rim: "#8a5a3c", chair: "#7a4b32", text: "#1a1714" },
  chosen: { top: "#b8431e", rim: "#f5f1ea", chair: "#e0714d", text: "#ffffff" },
  off: { top: "none", rim: "#7d7266", chair: "none", text: "#a39a8d" },
};

/** Where the chairs go: around a round table, or along the sides of a square one. */
function chairs(t: TableChoice, W: number, H: number) {
  const n = t.max;
  if (t.shape === "round") {
    const r = Math.min(W, H) / 2 - 2;
    return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * 2 * Math.PI - Math.PI / 2;
      return { x: W / 2 + r * Math.cos(a), y: H / 2 + r * Math.sin(a), turn: (a * 180) / Math.PI + 90 };
    });
  }
  const ends = n >= 5 ? 2 : 0;
  const top = Math.ceil((n - ends) / 2);
  const side = (count: number, y: number, turn: number) => Array.from({ length: count }, (_, i) => ({ x: 7 + ((W - 14) * (i + 0.5)) / count, y, turn }));
  return [
    ...side(top, 2, 0),
    ...side(n - ends - top, H - 2, 180),
    ...(ends ? [{ x: 2, y: H / 2, turn: -90 }, { x: W - 2, y: H / 2, turn: 90 }] : []),
  ];
}

function TableArt({ table: t, look }: { table: TableChoice; look: keyof typeof LOOK }) {
  const W = t.w * 10;
  const H = t.h * 10;
  const c = LOOK[look];
  const off = look === "off";
  const line = { stroke: c.rim, strokeWidth: off ? 0.5 : 0.9, strokeDasharray: off ? "1.6 1.4" : undefined };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="size-full overflow-visible" aria-hidden>
      {!off && <ellipse cx={W / 2} cy={H / 2 + 1.5} rx={W / 2 - 3} ry={H / 2 - 3} fill="#000" opacity="0.28" />}
      {chairs(t, W, H).map((s, i) => (
        <g key={i} transform={`translate(${s.x} ${s.y}) rotate(${s.turn})`}>
          <rect x={-3} y={-2.2} width={6} height={5} rx={1.6} fill={c.chair} stroke={off ? c.rim : "none"} strokeWidth={0.4} />
          {!off && <rect x={-3.2} y={-2.8} width={6.4} height={1.5} rx={0.75} fill={c.chair} stroke="#1a1714" strokeWidth={0.25} />}
        </g>
      ))}
      {t.shape === "round" ? (
        <circle cx={W / 2} cy={H / 2} r={Math.min(W, H) / 2 - 4.5} fill={c.top} {...line} />
      ) : (
        <rect x={4.5} y={4.5} width={W - 9} height={H - 9} rx={2.4} fill={c.top} {...line} />
      )}
      <text x={W / 2} y={H / 2} dy="0.35em" textAnchor="middle" fontSize={8.5} fill={c.text} style={{ fontFamily: "var(--font-display)" }}>{t.label}</text>
    </svg>
  );
}
