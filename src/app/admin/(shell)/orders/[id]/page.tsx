import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { OrderActions } from "../order-actions";
import { PaymentBadge, StatusBadge } from "@/components/admin/order-badges";
import { streamed } from "@/components/admin/page-skeleton";
import { LiveRefresh } from "@/components/ops/live-refresh";
import { Card, PageHeader } from "@/components/ui";
import { formatCents } from "@/domain/money";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { STATUS_LABEL } from "@/domain/order-state";
import { formatUsPhone } from "@/lib/format";
import { requireStaff } from "@/server/auth";
import { getOpsSettings, getOrderDetail } from "@/server/queries/orders";

export const metadata: Metadata = { title: "Order" };

async function OrderPage({ params }: PageProps<"/admin/orders/[id]">) {
  const staff = await requireStaff();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [detail, settings] = await Promise.all([getOrderDetail(staff.locationId, id), getOpsSettings(staff.locationId)]);
  if (!detail) notFound();
  const { order: o, items, events, staffNames } = detail;
  const when = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: settings.timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  const totals: [string, number][] = [["Subtotal", o.subtotal_cents], ["Service charge", o.service_charge_cents], ["Tax", o.tax_cents], ["Tip", o.tip_cents]];

  return (
    <>
      <LiveRefresh topic={`ops:${staff.locationId}`} isPrivate />
      <PageHeader title={`Order #${o.order_number}`} description={`Placed ${when(o.created_at)}`} back={{ href: "/admin/orders", label: "Orders" }} actions={<OrderActions order={o} role={staff.role} />} />
      <div className="mb-6 flex flex-wrap gap-2"><StatusBadge status={o.status} /><PaymentBadge method={o.payment_method} status={o.payment_status} cancelled={o.status === "cancelled"} /></div>
      {o.status === "cancelled" && <p className="mb-6 rounded-xl border border-line bg-paper px-5 py-3 text-sm">Cancelled: {o.cancel_reason}</p>}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card title="Items">
          <ul className="divide-y divide-line">
            {items.map((i) => (
              <li key={i.id} className="flex justify-between gap-4 py-3 first:pt-0">
                <div>
                  <p>{i.quantity}× {i.name}</p>
                  <p className="text-sm text-smoke">{((i.modifiers ?? []) as { name: string }[]).map((m) => m.name).join(", ")}</p>
                  {i.notes && <p className="text-sm text-ember">“{i.notes}”</p>}
                </div>
                <span className="tabular">{formatCents(i.line_total_cents)}</span>
              </li>
            ))}
          </ul>
          <dl className="space-y-1 border-t border-line pt-3 text-sm tabular">
            {totals.filter(([l, c]) => c > 0 || l === "Tax").map(([l, c]) => <div key={l} className="flex justify-between"><dt>{l}</dt><dd>{formatCents(c)}</dd></div>)}
            <div className="flex justify-between pt-1 text-base font-semibold"><dt>Total</dt><dd>{formatCents(o.total_cents)}</dd></div>
          </dl>
        </Card>
        <div className="space-y-6">
          <Card title="Guest">
            <p className="font-medium">{o.customer_name}</p>
            {o.customer_email && <p className="text-sm break-words"><a href={`mailto:${o.customer_email}`} className="text-ember hover:underline">{o.customer_email}</a></p>}
            {o.customer_phone && <p className="text-sm"><a href={`tel:${o.customer_phone}`} className="text-ember hover:underline">{formatUsPhone(o.customer_phone)}</a></p>}
            {o.type === "pickup" && <p className="mt-3 text-sm">Pickup {o.is_asap ? "ASAP, about" : ""} {when(o.pickup_at)}</p>}
            {o.type === "dine_in" && <p className="mt-3 text-sm">{o.is_held ? `Pre-ordered for ${when(o.pickup_at)}. Cooking starts when they're seated.` : o.table_label}</p>}
            {o.reservation_id && FRONT_ROLES.includes(staff.role) && (
              <p className="text-sm"><Link href={`/admin/floor/visit/${o.reservation_id}`} className="text-ember hover:underline">{o.is_held ? "Open reservation" : "Open bill"}</Link></p>
            )}
            {o.notes && <p className="mt-3 text-sm text-ember">“{o.notes}”</p>}
          </Card>
          <Card title="Timeline">
            <ol className="space-y-3 text-sm">
              {events.map((e) => (
                <li key={e.id}>
                  <span className="font-medium">{STATUS_LABEL[e.to_status]}</span>
                  <span className="block text-smoke">{when(e.created_at)} · {e.actor_id ? (staffNames.get(e.actor_id) ?? "Staff") : e.to_status === "received" ? "Guest" : "System"}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}

export default streamed(OrderPage);
