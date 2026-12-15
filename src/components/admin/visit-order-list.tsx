import Link from "next/link";
import { OrderActions } from "@/app/admin/(shell)/orders/order-actions";
import { formatClock } from "@/domain/hours";
import { formatCents } from "@/domain/money";
import type { VisitOrderRow } from "@/server/queries/reservations";
import type { StaffRole } from "@/types/database";
import { PaymentBadge, StatusBadge } from "./order-badges";

/** A party's orders, with what can happen next on each. */
export function VisitOrderList({ orders, role, timeZone }: { orders: VisitOrderRow[]; role: StaffRole; timeZone: string }) {
  return (
    <ul className="-my-4 divide-y divide-line">
      {orders.map((o) => (
        <li key={o.id} className="space-y-3 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href={`/admin/orders/${o.id}`} className="hover:text-ember">
              <span className="tabular font-semibold">#{o.order_number}</span> <span className="text-sm text-smoke">{formatClock(new Date(o.created_at), timeZone)}, {o.customer_name}</span>
            </Link>
            <span className="flex gap-2"><StatusBadge status={o.status} /><PaymentBadge method={o.payment_method} status={o.payment_status} cancelled={o.status === "cancelled"} /></span>
          </div>
          <ul className={o.status === "cancelled" ? "text-sm text-smoke line-through" : "text-sm"}>
            {o.items.map((i) => (
              <li key={i.id} className="flex justify-between gap-4">
                <span>
                  {i.quantity}× {i.name}
                  <span className="text-smoke"> {((i.modifiers ?? []) as { name: string }[]).map((m) => m.name).join(", ")}</span>
                  {i.notes && <span className="text-ember"> “{i.notes}”</span>}
                </span>
                <span className="tabular">{formatCents(i.line_total_cents)}</span>
              </li>
            ))}
          </ul>
          {o.notes && <p className="text-sm text-ember">“{o.notes}”</p>}
          <OrderActions order={o} role={role} compact />
        </li>
      ))}
    </ul>
  );
}
