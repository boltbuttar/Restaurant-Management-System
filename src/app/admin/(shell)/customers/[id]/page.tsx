import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PaymentBadge, StatusBadge } from "@/components/admin/order-badges";
import { streamed } from "@/components/admin/page-skeleton";
import { ReservationBadge } from "@/components/admin/reservation-actions";
import { Stat } from "@/components/admin/stat";
import { Card, PageHeader } from "@/components/ui";
import { guests } from "@/domain/availability";
import { formatCents } from "@/domain/money";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { formatUsPhone } from "@/lib/format";
import { requireStaff } from "@/server/auth";
import { getCustomer } from "@/server/queries/customers";
import { getToday } from "@/server/queries/reports";

export const metadata: Metadata = { title: "Customer" };
const SHOWN = 50;

async function CustomerPage({ params }: PageProps<"/admin/customers/[id]">) {
  const staff = await requireStaff(...FRONT_ROLES);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [found, { timeZone }] = await Promise.all([getCustomer(staff.locationId, id), getToday(staff.locationId)]);
  if (!found) notFound();
  const { customer: c, orders, reservations, spentCents } = found;
  const when = new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "medium", timeStyle: "short" });
  const visits = reservations.filter((r) => r.status === "seated" || r.status === "completed").length;
  const noShows = reservations.filter((r) => r.status === "no_show").length;
  return (
    <>
      <PageHeader
        title={c.name}
        back={{ href: "/admin/customers", label: "Customers" }}
        description={<>
          <a href={`mailto:${c.email}`} className="hover:text-ember">{c.email}</a>
          {c.phone && <> · <a href={`tel:${c.phone}`} className="hover:text-ember">{formatUsPhone(c.phone)}</a></>}
          {" · "}{c.marketing_opt_in ? "Agreed to news by email" : "No marketing emails"}
        </>}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Orders" value={orders.length} />
        <Stat label="Spent" value={formatCents(spentCents)} note="Paid, including tax and tips" />
        <Stat label="Visits" value={visits} note={noShows ? `${noShows} no-show${noShows === 1 ? "" : "s"}` : "With a reservation"} />
      </div>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <Card title="Orders">
          {orders.length === 0 ? <p className="text-sm text-smoke">No orders.</p> : (
            <ul className="divide-y divide-line text-sm">
              {orders.slice(0, SHOWN).map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <Link href={`/admin/orders/${o.id}`} className="hover:text-ember"><span className="tabular font-medium">#{o.order_number}</span> <span className="text-smoke">{when.format(new Date(o.created_at))}</span></Link>
                  <span className="flex items-center gap-2"><StatusBadge status={o.status} /><PaymentBadge method={o.payment_method} status={o.payment_status} cancelled={o.status === "cancelled"} /><span className="tabular w-16 text-right">{formatCents(o.total_cents)}</span></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Reservations">
          {reservations.length === 0 ? <p className="text-sm text-smoke">No reservations.</p> : (
            <ul className="divide-y divide-line text-sm">
              {reservations.slice(0, SHOWN).map((r) => (
                <li key={r.id} className="flex justify-between gap-2 py-2.5">
                  <Link href={`/admin/reservations/${r.id}`} className="hover:text-ember">{when.format(new Date(r.starts_at))}, {guests(r.party_size)}</Link>
                  <ReservationBadge status={r.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

export default streamed(CustomerPage);
