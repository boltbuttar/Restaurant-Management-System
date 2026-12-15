"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { formatCents } from "@/domain/money";
import { removePreorder } from "@/server/actions/dine-in";
import type { VisitOrder } from "@/server/dine-in";

/** Food ordered ahead, on the guest's reservation page. */
export function Preorders({ token, orders }: { token: string; orders: VisitOrder[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const live = orders.filter((o) => o.status !== "cancelled");

  return (
    <section aria-labelledby="ahead" className="mt-10 border-t border-ash pt-8">
      <h2 id="ahead" className="font-display text-3xl">Order ahead</h2>
      {live.length === 0 ? (
        <p className="mt-2 text-char/80">Know what you want? Add it now and we&apos;ll start cooking when you sit down. You pay at the restaurant.</p>
      ) : (
        <ul className="mt-4 divide-y divide-ash rounded-3xl bg-paper px-6">
          {live.map((o) => (
            <li key={o.order_number} className="flex flex-wrap items-start justify-between gap-4 py-4">
              <div>
                {o.items.map((i, n) => <p key={n}>{i.quantity}× {i.name}{i.modifiers.length > 0 && <span className="text-sm text-smoke"> {i.modifiers.map((m) => m.name).join(", ")}</span>}</p>)}
                <p className="tabular mt-1 text-sm text-smoke">{formatCents(o.total_cents)} with tax, paid at the restaurant</p>
              </div>
              <button type="button" disabled={pending} className="text-danger underline-offset-4 hover:underline disabled:opacity-50"
                onClick={() => startTransition(async () => {
                  const r = await removePreorder(token, o.order_number).catch(() => null);
                  setError(r?.ok ? null : (r?.error ?? "Check your connection and try again."));
                  router.refresh();
                })}>
                Remove<span className="sr-only"> order {o.order_number}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
      <Link href={`/reservation/${token}/order`} className="mt-5 inline-flex h-12 items-center rounded-full border border-char px-6 font-medium hover:bg-char hover:text-bone">
        {live.length ? "Add more food" : "Choose food"}
      </Link>
    </section>
  );
}
