import type { ReactNode, Ref } from "react";
import { GRID } from "@/lib/validation/reservation";

type Box = { x: number; y: number; w: number; h: number };

/** Grid cells -> CSS percentages, with a small gap between neighbours. */
export const tableBox = (t: Box) => ({
  left: `${(t.x / GRID.columns) * 100}%`,
  top: `${(t.y / GRID.rows) * 100}%`,
  width: `${(t.w / GRID.columns) * 100}%`,
  height: `${(t.h / GRID.rows) * 100}%`,
});

/** The floor: 24 x 16 cells, scrolls sideways on small screens. */
export function FloorGrid({ children, ref, lines = false }: { children: ReactNode; ref?: Ref<HTMLDivElement>; lines?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-paper p-2">
      <div
        ref={ref}
        className="relative min-w-xl"
        style={{
          aspectRatio: `${GRID.columns} / ${GRID.rows}`,
          ...(lines && {
            backgroundImage: "linear-gradient(to right, var(--color-line) 1px, transparent 1px), linear-gradient(to bottom, var(--color-line) 1px, transparent 1px)",
            backgroundSize: `${100 / GRID.columns}% ${100 / GRID.rows}%`,
          }),
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** Area names, written just above each area's first table. */
export function AreaLabels({ tables }: { tables: (Box & { area: string })[] }) {
  const first = new Map<string, Box>();
  for (const t of tables) {
    const f = first.get(t.area);
    if (!f || t.y < f.y || (t.y === f.y && t.x < f.x)) first.set(t.area, t);
  }
  return [...first].map(([area, t]) => (
    <span key={area} aria-hidden className="pointer-events-none absolute -translate-y-full text-xs whitespace-nowrap text-smoke" style={{ left: tableBox(t).left, top: tableBox(t).top }}>
      {area}
    </span>
  ));
}
