"use client";
/**
 * Net sales per day (or week): one series, one color, one axis. Plain HTML so
 * it stays crisp at any width. Hover, tap or arrow keys show the details;
 * the same numbers are in the table below it.
 */
import { useState, type KeyboardEvent } from "react";
import { formatCents } from "@/domain/money";
import { axisTicks, shortDate, type Bucket } from "@/domain/report";

// trailingZeroDisplay: Node and browsers otherwise disagree about "$1K" and "$1.0K".
const compact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1, trailingZeroDisplay: "stripIfInteger" });
const orders = (n: number) => `${n.toLocaleString("en-US")} order${n === 1 ? "" : "s"}`;

export function SalesChart({ buckets }: { buckets: Bucket[] }) {
  const [active, setActive] = useState<number | null>(null);
  const ticks = axisTicks(Math.max(...buckets.map((b) => b.net_cents)) / 100).map((t) => t * 100);
  const top = ticks.at(-1) || 1;
  const every = Math.ceil(buckets.length / 8); // at most about 8 date labels
  const b = active === null ? null : buckets[active];

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") setActive(null);
    const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    setActive((i) => (i === null ? (step > 0 ? 0 : buckets.length - 1) : Math.min(buckets.length - 1, Math.max(0, i + step))));
  }

  return (
    <div className="pt-4">
      <div
        role="group"
        tabIndex={0}
        aria-label="Net sales chart. Use the left and right arrow keys to read each bar."
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
        className="relative ml-12 h-56 rounded"
      >
        {ticks.map((t) => (
          <div key={t} aria-hidden className="absolute inset-x-0 border-t border-line" style={{ bottom: `${(t / top) * 100}%` }}>
            <span className="tabular absolute -top-2 -left-12 w-10 text-right text-xs text-smoke">{compact.format(t / 100)}</span>
          </div>
        ))}
        <div className="absolute inset-0 flex">
          {buckets.map((x, i) => (
            <div key={x.from} onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} className="flex h-full min-w-0 flex-1 items-end justify-center px-px">
              <div
                className={`w-full max-w-6 rounded-t bg-ember transition-opacity ${active !== null && active !== i ? "opacity-45" : ""}`}
                style={{ height: `${(x.net_cents / top) * 100}%` }}
              />
            </div>
          ))}
        </div>
        {b && active !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line bg-paper px-3 py-2 text-center text-sm whitespace-nowrap shadow-md"
            style={{ left: `clamp(3rem, ${((active + 0.5) / buckets.length) * 100}%, calc(100% - 4rem))` }}
          >
            <p className="font-semibold">{formatCents(b.net_cents)}</p>
            <p className="text-smoke">{b.label}</p>
            <p className="text-smoke">{orders(b.orders)}</p>
          </div>
        )}
      </div>
      <div aria-hidden className="mt-2 ml-12 flex text-xs text-smoke">
        {buckets.map((x, i) => (
          <span key={x.from} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">
            {i % every === 0 && <span className={(i / every) % 2 ? "max-sm:hidden" : ""}>{shortDate(x.from)}</span>}
          </span>
        ))}
      </div>
      <p aria-live="polite" className="sr-only">{b && `${b.label}: ${formatCents(b.net_cents)}, ${orders(b.orders)}`}</p>
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer text-smoke hover:text-char">Show as a table</summary>
        <table className="mt-3 w-full max-w-md">
          <thead className="text-left text-xs text-smoke">
            <tr>
              <th scope="col" className="py-1 font-medium">Date</th>
              <th scope="col" className="py-1 text-right font-medium">Orders</th>
              <th scope="col" className="py-1 text-right font-medium">Net sales</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {buckets.map((x) => (
              <tr key={x.from} className="border-t border-line">
                <td className="py-1.5">{x.label}</td>
                <td className="py-1.5 text-right">{x.orders}</td>
                <td className="py-1.5 text-right">{formatCents(x.net_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
