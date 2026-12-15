"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button, Checkbox, cn, Field, Input, SaveBar, Select } from "@/components/ui";
import { useAction } from "@/components/ui/use-action";
import { GRID, type FloorPlanInput } from "@/lib/validation/reservation";
import { saveFloorPlan } from "@/server/actions/reservations";
import { AreaLabels, FloorGrid, tableBox } from "../floor-grid";

type Plan = FloorPlanInput[number];

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
/** Keep a table on the floor after any move or resize. */
const fit = (t: Plan): Plan => ({ ...t, x: clamp(t.x, 0, GRID.columns - t.w), y: clamp(t.y, 0, GRID.rows - t.h) });
const overlap = (a: Plan, b: Plan) => a.id !== b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** First empty 3 x 3 spot for a new table. */
function emptySpot(tables: Plan[]): { x: number; y: number } {
  const probe = { id: "", w: 3, h: 3 } as Plan;
  for (let y = 1; y <= GRID.rows - 3; y++) {
    for (let x = 1; x <= GRID.columns - 3; x++) if (!tables.some((t) => overlap({ ...probe, x, y }, t))) return { x, y };
  }
  return { x: 0, y: 0 };
}

export function FloorEditor({ initial }: { initial: Plan[] }) {
  const router = useRouter();
  const [tables, setTables] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { run, pending } = useAction(saveFloorPlan);
  const grid = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; px: number; py: number; x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };
  const selected = tables.find((t) => t.id === selectedId);
  const dirty = JSON.stringify(tables) !== JSON.stringify(saved);

  const change = (id: string, patch: Partial<Plan>) => setTables((ts) => ts.map((t) => (t.id === id ? fit({ ...t, ...patch }) : t)));

  function add() {
    const numbers = tables.map((t) => Number(t.label)).filter(Number.isInteger);
    const id = crypto.randomUUID();
    setTables([...tables, { id, label: String(Math.max(0, ...numbers) + 1), area: selected?.area ?? tables[0]?.area ?? "Main room", seats_min: 1, seats_max: 4, shape: "square", w: 3, h: 3, is_bookable: true, ...emptySpot(tables) }]);
    setSelectedId(id);
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || !grid.current) return;
    const cell = grid.current.clientWidth / GRID.columns;
    change(d.id, { x: d.x + Math.round((e.clientX - d.px) / cell), y: d.y + Math.round((e.clientY - d.py) / cell) });
  }
  const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

  // An emptied number box becomes 0 and is caught by validation on save.
  const num = (id: string, label: string, k: "seats_min" | "seats_max" | "w" | "h", min: number, max: number, t: Plan) => (
    <Field label={label} htmlFor={id}>
      <Input id={id} type="number" min={min} max={max} value={t[k] || ""} onChange={(e) => {
        const v = Math.trunc(Number(e.target.value));
        change(t.id, { [k]: k === "w" || k === "h" ? clamp(v, min, max) : v });
      }} />
    </Field>
  );

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await run(tables);
        if (r.ok) {
          setSaved(tables);
          router.refresh();
        }
      }}
    >
      {/* Not while dragging: the bar would push the floor away from the pointer. */}
      <SaveBar visible={dirty && !dragging} saving={pending} onDiscard={() => { setTables(saved); setSelectedId(null); }} />
      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <div className="min-w-0">
          <FloorGrid ref={grid} lines>
            <AreaLabels tables={tables} />
            {tables.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={t.id === selectedId}
                aria-label={`Table ${t.label}, ${t.area}, column ${t.x + 1}, row ${t.y + 1}`}
                style={tableBox(t)}
                onClick={() => setSelectedId(t.id)}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setSelectedId(t.id);
                  drag.current = { id: t.id, px: e.clientX, py: e.clientY, x: t.x, y: t.y };
                  setDragging(true);
                }}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onKeyDown={(e) => {
                  const a = ARROWS[e.key];
                  if (!a) return;
                  e.preventDefault();
                  setSelectedId(t.id);
                  change(t.id, { x: t.x + a[0], y: t.y + a[1] });
                }}
                className={cn(
                  "absolute flex cursor-grab touch-none flex-col items-center justify-center border-2 bg-paper text-center leading-tight select-none active:cursor-grabbing",
                  t.shape === "round" ? "rounded-full" : "rounded-xl",
                  tables.some((o) => overlap(o, t)) ? "border-danger bg-danger/10" : t.is_bookable ? "border-char" : "border-ash text-smoke",
                  t.id === selectedId && "z-10 ring-2 ring-ember ring-offset-2",
                )}
              >
                <span className="max-w-full truncate font-semibold">{t.label || "?"}</span>
                <span className="text-xs">{t.seats_max} seats</span>
              </button>
            ))}
          </FloorGrid>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <Button onClick={add}>Add table</Button>
            {tables.some((a) => tables.some((b) => overlap(a, b))) && <p role="status" className="text-sm text-danger">Tables in red overlap.</p>}
          </div>
        </div>

        <aside className="h-fit rounded-xl border border-line bg-paper p-5">
          {selected ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Name" htmlFor="t-label"><Input id="t-label" maxLength={12} value={selected.label} onChange={(e) => change(selected.id, { label: e.target.value })} /></Field>
                <Field label="Area" htmlFor="t-area"><Input id="t-area" maxLength={40} list="areas" value={selected.area} onChange={(e) => change(selected.id, { area: e.target.value })} /></Field>
                <datalist id="areas">{[...new Set(tables.map((t) => t.area))].map((a) => <option key={a} value={a} />)}</datalist>
                {num("t-min", "Fewest guests", "seats_min", 1, 40, selected)}
                {num("t-max", "Most guests", "seats_max", 1, 40, selected)}
                {num("t-w", "Width", "w", 2, 12, selected)}
                {num("t-h", "Depth", "h", 2, 12, selected)}
              </div>
              <Field label="Shape" htmlFor="t-shape">
                <Select id="t-shape" value={selected.shape} onChange={(e) => change(selected.id, { shape: e.target.value === "round" ? "round" : "square" })}>
                  <option value="square">Square</option>
                  <option value="round">Round</option>
                </Select>
              </Field>
              <Checkbox label="Offer for online reservations" checked={selected.is_bookable} onChange={(e) => change(selected.id, { is_bookable: e.target.checked })} />
              <Button variant="danger" size="sm" onClick={() => { setTables(tables.filter((t) => t.id !== selected.id)); setSelectedId(null); }}>Remove table</Button>
            </div>
          ) : (
            <p className="text-sm text-smoke">Select a table to rename it, set its seats or remove it. Nothing changes for guests until you save.</p>
          )}
        </aside>
      </div>
    </form>
  );
}
