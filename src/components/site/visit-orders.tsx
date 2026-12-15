import { formatCents } from "@/domain/money";
import type { OrderStatus } from "@/types/database";
import type { VisitOrder } from "@/server/dine-in";

/** Order states in a guest's words. */
const LABEL: Record<OrderStatus, string> = {
  received: "Sent to the kitchen",
  accepted: "Sent to the kitchen",
  preparing: "Being prepared",
  ready: "On its way to you",
  picked_up: "Served",
  served: "Served",
  cancelled: "Cancelled",
};

/** Everything this party has ordered, newest first, and what's left to pay. */
export function VisitOrders({ orders }: { orders: VisitOrder[] }) {
  if (!orders.length) return null;
  const live = orders.filter((o) => o.status !== "cancelled");
  const total = live.reduce((n, o) => n + o.total_cents, 0);
  const due = live.filter((o) => o.payment_status === "unpaid").reduce((n, o) => n + o.total_cents, 0);
  return (
    <section aria-labelledby="ordered" className="bg-paper shadow-paper p-6">
      <h2 id="ordered" className="font-display text-2xl">Ordered so far</h2>
      <ul className="mt-2 divide-y divide-ash" aria-live="polite">
        {[...orders].reverse().map((o) => (
          <li key={o.order_number} className="py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <p className={o.status === "cancelled" ? "text-smoke" : o.status === "ready" ? "font-medium text-ok" : "font-medium"}>{LABEL[o.status]}</p>
              <p className="text-sm text-smoke">Order #{o.order_number}</p>
            </div>
            <ul className={`mt-1 ${o.status === "cancelled" ? "text-smoke line-through" : "text-char/80"}`}>
              {o.items.map((i, n) => (
                <li key={n} className="flex justify-between gap-4">
                  <span>{i.quantity}× {i.name}{i.modifiers.length > 0 && <span className="text-sm text-smoke"> {i.modifiers.map((m) => m.name).join(", ")}</span>}</span>
                  <span className="tabular">{formatCents(i.line_total_cents)}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <dl className="tabular border-t border-ash pt-3">
        <div className="flex justify-between"><dt>Total with tax</dt><dd>{formatCents(total)}</dd></div>
        <div className="mt-1 flex justify-between text-lg font-semibold">
          {due > 0 ? <><dt>To pay at the end</dt><dd>{formatCents(due)}</dd></> : <dt>{total > 0 ? "All paid. Thank you!" : "Nothing to pay"}</dt>}
        </div>
      </dl>
    </section>
  );
}
