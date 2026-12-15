import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { streamed } from "@/components/admin/page-skeleton";
import { ReservationActions, ReservationBadge } from "@/components/admin/reservation-actions";
import { VisitOrderList } from "@/components/admin/visit-order-list";
import { LiveRefresh } from "@/components/ops/live-refresh";
import { QrCode } from "@/components/qr-code";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { guests } from "@/domain/availability";
import { formatClock } from "@/domain/hours";
import { formatCents } from "@/domain/money";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { requireStaff } from "@/server/auth";
import { getPublicMenu } from "@/server/public-menu";
import { getBookingSettings, getReservation, getTables, getVisitOrders } from "@/server/queries/reservations";
import { siteUrl } from "@/server/seo";
import { PayBill } from "./pay-bill";

export const metadata: Metadata = { title: "Table bill" };

/** One seated party: what they ordered, their bill, and the code they order with. */
async function VisitPage({ params }: PageProps<"/admin/floor/visit/[id]">) {
  const staff = await requireStaff(...FRONT_ROLES);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [r, { timeZone: tz }, tables, orders, menu] = await Promise.all([
    getReservation(staff.locationId, id), getBookingSettings(staff.locationId), getTables(staff.locationId, true), getVisitOrders(id), getPublicMenu(),
  ]);
  if (!r) notFound();
  if (r.status !== "seated" && r.status !== "completed") redirect(`/admin/reservations/${id}`);

  const mine = tables.filter((t) => r.tableIds.includes(t.id));
  const name = `Table ${mine.map((t) => t.label).join(" + ")}`;
  const live = orders.filter((o) => o.status !== "cancelled");
  const sum = (k: "subtotal_cents" | "service_charge_cents" | "tax_cents" | "tip_cents" | "total_cents") => live.reduce((n, o) => n + o[k], 0);
  const due = live.filter((o) => o.payment_status === "unpaid").reduce((n, o) => n + o.total_cents, 0);
  const seated = r.status === "seated";
  const clock = (iso: string) => formatClock(new Date(iso), tz);
  const times = [guests(r.party_size), r.seated_at && `seated at ${clock(r.seated_at)}`, seated ? `table held until ${clock(r.ends_at)}` : r.completed_at && `left at ${clock(r.completed_at)}`];
  const rows = ([["Subtotal", sum("subtotal_cents")], ["Service charge", sum("service_charge_cents")], ["Tax", sum("tax_cents")], ["Tips", sum("tip_cents")]] as const)
    .filter(([l, c]) => c > 0 || l === "Subtotal" || l === "Tax");

  return (
    <>
      <LiveRefresh topic={`floor:${staff.locationId}`} isPrivate />
      <PageHeader
        title={`${name}: ${r.guest_name}`}
        description={times.filter(Boolean).join(", ")}
        back={{ href: "/admin/floor", label: "Floor" }}
        actions={seated && <ButtonLink variant="primary" href={`/admin/floor/visit/${id}/order`}>Take order</ButtonLink>}
      />
      {(r.notes || r.staff_notes) && <p className="mb-6 rounded-xl border border-line bg-paper px-5 py-3 text-sm">{[r.notes && `“${r.notes}”`, r.staff_notes].filter(Boolean).join(" · ")}</p>}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card title="Orders">
          {orders.length ? <VisitOrderList orders={orders} role={staff.role} timeZone={tz} /> : <p className="text-sm text-smoke">Nothing ordered yet.{seated && " Guests can order with the code on their table, or you can take the order."}</p>}
        </Card>
        <div className="space-y-6">
          <Card title="Bill">
            <dl className="tabular space-y-1 text-sm">
              {rows.map(([l, c]) => <div key={l} className="flex justify-between"><dt>{l}</dt><dd>{formatCents(c)}</dd></div>)}
              <div className="flex justify-between border-t border-line pt-2 text-base font-semibold"><dt>Total</dt><dd>{formatCents(sum("total_cents"))}</dd></div>
              {live.length > 0 && <div className="flex justify-between"><dt>Still to pay</dt><dd className={due ? "font-semibold text-warn" : "text-ok"}>{due ? formatCents(due) : "Paid"}</dd></div>}
            </dl>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {due > 0 && <PayBill visitId={id} dueCents={due} place={name} />}
              {seated ? <ReservationActions reservation={r} now={0} /> : <ReservationBadge status={r.status} />}
            </div>
          </Card>
          {seated && menu?.location.tableOrdering && (
            <Card title="Guests order here">
              <div className="flex flex-wrap gap-4">
                {mine.map((t) => (
                  <div key={t.id} className="text-center text-sm">
                    <QrCode value={siteUrl(`/t/${t.qr_token}`)} label={`QR code to order at table ${t.label}`} className="w-36 rounded-lg border border-line" />
                    <a href={`/t/${t.qr_token}`} target="_blank" rel="noreferrer" className="mt-1 inline-block text-ember hover:underline">Open table {t.label}</a>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-sm text-smoke">Same code as the one printed on the table.</p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

export default streamed(VisitPage);
