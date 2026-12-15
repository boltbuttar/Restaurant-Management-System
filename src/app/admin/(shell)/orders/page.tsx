import type { Metadata } from "next";
import Link from "next/link";
import { OrderActions } from "./order-actions";
import { PaymentBadge, StatusBadge } from "@/components/admin/order-badges";
import { streamed } from "@/components/admin/page-skeleton";
import { LiveRefresh } from "@/components/ops/live-refresh";
import { Button, EmptyState, Input, PageHeader, cn } from "@/components/ui";
import { formatSlot } from "@/domain/hours";
import { formatCents } from "@/domain/money";
import { requireStaff } from "@/server/auth";
import { ORDERS_PAGE_SIZE, getOpsSettings, listOrders, type OrderView } from "@/server/queries/orders";

export const metadata: Metadata = { title: "Orders" };

const VIEWS: { key: OrderView; label: string }[] = [
  { key: "active", label: "Active" },
  { key: "done", label: "Completed" },
  { key: "cancelled", label: "Cancelled" },
  { key: "all", label: "All" },
];

async function OrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  const staff = await requireStaff();
  const sp = await searchParams;
  const view = VIEWS.find((v) => v.key === sp.view)?.key ?? "active";
  const q = typeof sp.q === "string" ? sp.q : "";
  const page = Math.min(1000, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const [{ orders, total }, settings] = await Promise.all([listOrders(staff.locationId, { view, q, page }), getOpsSettings(staff.locationId)]);
  const now = new Date();
  const href = (v: OrderView, p = 1) => `/admin/orders?${new URLSearchParams({ view: v, ...(q && { q }), ...(p > 1 && { page: String(p) }) })}`;

  return (
    <>
      <LiveRefresh topic={`ops:${staff.locationId}`} isPrivate />
      <PageHeader title="Orders" description="Updates by itself as orders come in." />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Order views" className="flex gap-1">
          {VIEWS.map((v) => (
            <Link key={v.key} href={href(v.key)} aria-current={v.key === view ? "page" : undefined}
              className={cn("rounded-lg px-3 py-2 text-sm font-medium", v.key === view ? "bg-char text-paper" : "hover:bg-line")}>
              {v.label}
            </Link>
          ))}
        </nav>
        <form className="flex gap-2" role="search">
          <input type="hidden" name="view" value={view} />
          <Input name="q" defaultValue={q} placeholder="Order number or name" aria-label="Search orders" className="w-56" />
          <Button type="submit">Search</Button>
        </form>
      </div>

      {orders.length === 0 ? (
        <EmptyState title={q ? "No orders match" : view === "active" ? "No active orders" : "No orders yet"}>
          {q ? "Try another number or name, or look under All." : "New orders show up here right away."}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-paper">
          {orders.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
              <Link href={`/admin/orders/${o.id}`} className="min-w-44 flex-1 hover:text-ember">
                <span className="font-semibold tabular">#{o.order_number}</span> <span>{o.customer_name}</span>
                <span className="block text-sm text-smoke">
                  {o.table_label && o.table_label !== o.customer_name && `${o.table_label}, `}
                  {view === "active" && (o.is_held || o.type === "pickup") ? `${o.is_held ? "Pre-order for" : "Pickup"} ${formatSlot(new Date(o.pickup_at), now, settings.timeZone)}` :
                    new Intl.DateTimeFormat("en-US", { timeZone: settings.timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(o.created_at))}
                </span>
              </Link>
              <span className="flex gap-2"><StatusBadge status={o.status} /><PaymentBadge method={o.payment_method} status={o.payment_status} cancelled={o.status === "cancelled"} /></span>
              <span className="w-20 text-right tabular">{formatCents(o.total_cents)}</span>
              {view === "active" && <OrderActions order={o} role={staff.role} compact />}
            </li>
          ))}
        </ul>
      )}
      {total > ORDERS_PAGE_SIZE && (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
          {page > 1 ? <Link href={href(view, page - 1)} className="text-ember hover:underline">← Newer</Link> : <span />}
          <span className="text-smoke">Page {page} of {Math.ceil(total / ORDERS_PAGE_SIZE)}</span>
          {page * ORDERS_PAGE_SIZE < total ? <Link href={href(view, page + 1)} className="text-ember hover:underline">Older →</Link> : <span />}
        </nav>
      )}
    </>
  );
}

export default streamed(OrdersPage);
