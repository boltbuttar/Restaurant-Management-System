import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/components/ui";

/** One headline number. `delta` is a ratio (0.12 = up 12%), shown with `versus`. */
export function Stat({ label, value, href, tone, note, delta, versus }: {
  label: string;
  value: ReactNode;
  href?: string;
  tone?: "warn";
  note?: ReactNode;
  delta?: number | null;
  versus?: string;
}) {
  const up = (delta ?? 0) > 0.0005, down = (delta ?? 0) < -0.0005;
  const body = (
    <>
      <p className="text-sm text-smoke">{label}</p>
      <p className={cn("mt-1 text-3xl font-semibold", tone === "warn" && "text-warn")}>{value}</p>
      {note && <p className="mt-1 text-sm text-smoke">{note}</p>}
      {delta === null && <p className="mt-1 text-sm text-smoke">Nothing earlier to compare with</p>}
      {typeof delta === "number" && (
        <p className="mt-1 text-sm text-smoke">
          <span className={cn("font-medium", up && "text-ok", down && "text-danger")}>
            <span aria-hidden>{up ? "▲ " : down ? "▼ " : ""}</span>
            <span className="sr-only">{up ? "Up " : down ? "Down " : ""}</span>
            {Math.abs(delta * 100).toFixed(Math.abs(delta) < 0.1 ? 1 : 0)}%
          </span>{" "}
          {versus}
        </p>
      )}
    </>
  );
  const cls = "block rounded-xl border border-line bg-paper p-5";
  return href ? <Link href={href} className={`${cls} hover:border-ash`}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** Ranked rows with a thin bar each; the rows are the table view. */
export function RankedBars({ rows, empty }: { rows: { name: string; value: number; text: string; note?: string }[]; empty: string }) {
  if (!rows.length) return <p className="text-sm text-smoke">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.value)) || 1;
  return (
    <ol className="space-y-3">
      {rows.map((r, i) => (
        <li key={`${i}-${r.name}`} className="text-sm">
          <div className="flex justify-between gap-3">
            <span className="min-w-0 truncate">{r.name}{r.note && <span className="ml-2 text-smoke">{r.note}</span>}</span>
            <span className="tabular font-medium">{r.text}</span>
          </div>
          <div aria-hidden className="mt-1 h-1.5 rounded-r bg-ember" style={{ width: `${Math.max(1, (r.value / max) * 100)}%` }} />
        </li>
      ))}
    </ol>
  );
}
