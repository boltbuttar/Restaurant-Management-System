import type { Metadata } from "next";
import Link from "next/link";
import { streamed } from "@/components/admin/page-skeleton";
import { RankedBars, Stat } from "@/components/admin/stat";
import { LiveRefresh } from "@/components/ops/live-refresh";
import { Card, PageHeader } from "@/components/ui";
import { addDays } from "@/domain/availability";
import { formatCents } from "@/domain/money";
import { averageOrder } from "@/domain/report";
import { MENU_ROLES } from "@/domain/access";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { can, requireStaff } from "@/server/auth";
import { getItemList, getModifierGroups } from "@/server/queries/menu";
import { listOrders } from "@/server/queries/orders";
import { getReport, getToday } from "@/server/queries/reports";
import { listPending, listReservations } from "@/server/queries/reservations";

export const metadata: Metadata = { title: "Overview" };

/** Today at a glance. Sales are for owners and managers; everyone sees what needs doing. */
async function OverviewPage({ searchParams }: PageProps<"/admin">) {
  const staff = await requireStaff();
  const { today, timeZone } = await getToday(staff.locationId);
  const front = FRONT_ROLES.includes(staff.role);
  const menu = MENU_ROLES.includes(staff.role);
  const manages = can.viewReports(staff);
  const before = addDays(today, -1);
  const [{ denied }, items, groups, active, report, yesterday, booked, pending] = await Promise.all([
    searchParams,
    getItemList(staff.locationId),
    getModifierGroups(staff.locationId),
    listOrders(staff.locationId, { view: "active", q: "", page: 1 }),
    manages ? getReport(staff.locationId, today, today) : null,
    manages ? getReport(staff.locationId, before, before) : null,
    front ? listReservations(staff.locationId, today, 1, timeZone) : null,
    front ? listPending(staff.locationId) : [],
  ]);
  const bookings = booked?.filter((r) => r.source !== "walk_in" && r.status !== "cancelled" && r.status !== "no_show");
  const covers = bookings?.reduce((n, r) => n + r.party_size, 0) ?? 0;
  const soldOut = items.filter((i) => !i.is_available);
  const noPhoto = items.filter((i) => !i.image_path).length;

  return (
    <>
      <LiveRefresh topic={`ops:${staff.locationId}`} isPrivate />
      <PageHeader title={`Hi, ${staff.displayName.split(" ")[0]}`} description="Here's how today looks." />
      {denied && (
        <p role="alert" className="mb-6 rounded-lg bg-warn/10 px-4 py-3 text-sm text-warn">
          Your role doesn&apos;t have access to that page.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {report && yesterday && (
          <>
            <Stat label="Net sales today" value={formatCents(report.totals.net_cents)} href="/admin/reports?range=today" note={`Yesterday: ${formatCents(yesterday.totals.net_cents)}`} />
            <Stat label="Paid orders today" value={report.totals.orders} href="/admin/orders?view=all"
              note={report.totals.orders ? `${formatCents(averageOrder(report.totals))} on average` : `Yesterday: ${yesterday.totals.orders}`} />
          </>
        )}
        <Stat label="Active orders" value={active.total} href="/admin/orders" note="Not handed over yet" />
        {bookings && <Stat label="Reservations today" value={bookings.length} href="/admin/reservations" note={`${covers} guest${covers === 1 ? "" : "s"}`} />}
        {!report && <Stat label="Sold out" value={soldOut.length} href={menu ? "/admin/menu" : undefined} tone={soldOut.length ? "warn" : undefined} note={`of ${items.length} menu items`} />}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {report && (
          <Card title="Top sellers today">
            <RankedBars empty="Nothing sold yet today." rows={[...report.items].sort((a, b) => b.quantity - a.quantity).slice(0, 5).map((i) => ({ name: i.name, value: i.quantity, text: `${i.quantity} sold` }))} />
          </Card>
        )}
        <Card title="Needs attention">
          {pending.length === 0 && soldOut.length === 0 ? (
            <p className="text-sm text-smoke">Nothing right now.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {pending.length > 0 && (
                <li><Link href="/admin/reservations" className="text-ember underline-offset-4 hover:underline">{pending.length} reservation request{pending.length === 1 ? "" : "s"}</Link> waiting for approval</li>
              )}
              {soldOut.length > 0 && (
                <li>{menu ? <Link href="/admin/menu" className="text-ember underline-offset-4 hover:underline">{soldOut.length} sold out</Link> : `${soldOut.length} sold out`}: {soldOut.slice(0, 6).map((i) => i.name).join(", ")}{soldOut.length > 6 && "…"}</li>
              )}
            </ul>
          )}
        </Card>
        {can.editMenu(staff) && (
          <Card title="Menu checklist">
            <ul className="space-y-2 text-sm">
              <Check done={noPhoto === 0}>{noPhoto === 0 ? "Every item has a photo" : `${noPhoto} of ${items.length} items without a photo (photos sell)`}</Check>
              <Check done={groups.length > 0}>Modifier groups set up ({groups.length})</Check>
              <Check done={items.some((i) => i.dietary_tags.length > 0)}>Dietary tags added</Check>
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}

function Check({ done, children }: { done: boolean; children: React.ReactNode }) {
  return (
    <li className="flex gap-2">
      <span aria-hidden className={done ? "text-ok" : "text-smoke"}>{done ? "✓" : "○"}</span>
      <span className="sr-only">{done ? "Done:" : "To do:"}</span>
      {children}
    </li>
  );
}

export default streamed(OverviewPage);
