import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { streamed } from "@/components/admin/page-skeleton";
import { ReservationActions, ReservationBadge } from "@/components/admin/reservation-actions";
import { LiveRefresh } from "@/components/ops/live-refresh";
import { buttonClass, ButtonLink, Card, cn, EmptyState, PageHeader } from "@/components/ui";
import { addDays, formatDay, guests, zonedTime } from "@/domain/availability";
import { formatClock, localDateKey } from "@/domain/hours";
import { FRONT_ROLES, isOpenReservation } from "@/domain/reservation-state";
import { formatUsPhone } from "@/lib/format";
import { requireStaff } from "@/server/auth";
import { getBookingSettings, getTableLinks, getTables, listPending, listReservations } from "@/server/queries/reservations";
import { Timeline } from "./timeline";

export const metadata: Metadata = { title: "Reservations" };

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);

async function ReservationsPage({ searchParams }: PageProps<"/admin/reservations">) {
  const staff = await requireStaff(...FRONT_ROLES);
  const [sp, { timeZone }] = await Promise.all([searchParams, getBookingSettings(staff.locationId)]);
  const now = new Date();
  const today = localDateKey(now, timeZone);
  const date = isDate(sp.date) ? sp.date : today;
  const weekStart = addDays(date, -new Date(`${date}T00:00:00Z`).getUTCDay());

  const [week, pending, tables] = await Promise.all([
    listReservations(staff.locationId, weekStart, 7, timeZone),
    listPending(staff.locationId),
    getTables(staff.locationId, true),
  ]);
  // Walk-ins only show on the timeline: they explain why a table is taken.
  const allDay = week.filter((r) => r.day === date);
  const day = allDay.filter((r) => r.source !== "walk_in");
  const links = await getTableLinks(allDay.map((r) => r.id));
  const label = new Map(tables.map((t) => [t.id, t.label]));
  const isLive = (r: (typeof week)[number]) => r.status !== "cancelled" && r.status !== "no_show";
  const live = day.filter(isLive);
  const onTables = allDay.filter(isLive);
  const covers = live.reduce((n, r) => n + r.party_size, 0);
  const href = (d: string) => `/admin/reservations?date=${d}`;

  return (
    <>
      <LiveRefresh topic={`floor:${staff.locationId}`} isPrivate />
      <PageHeader
        title="Reservations"
        description={`${formatDay(zonedTime(date, 720, timeZone), timeZone)}: ${live.length} ${live.length === 1 ? "booking" : "bookings"}, ${guests(covers)}`}
        actions={<ButtonLink variant="primary" href={`/admin/reservations/new?date=${date < today ? today : date}`}>New reservation</ButtonLink>}
      />

      {pending.length > 0 && (
        <Card title={`Waiting for your approval (${pending.length})`} className="mb-6">
          <ul className="-my-3 divide-y divide-line">
            {pending.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <Link href={`/admin/reservations/${r.id}`} className="hover:text-ember">
                  <span className="font-medium">{r.guest_name}</span>, {guests(r.party_size)}
                  <span className="block text-sm text-smoke">{formatDay(new Date(r.starts_at), timeZone)}, {formatClock(new Date(r.starts_at), timeZone)}</span>
                </Link>
                <ReservationActions reservation={{ ...r, status: "pending" }} now={now.getTime()} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      <nav aria-label="Week" className="mb-6 flex items-stretch gap-1">
        <Link href={href(addDays(date, -7))} className={cn(buttonClass("ghost"), "h-auto px-2")}><ChevronLeft className="size-4" aria-hidden /><span className="sr-only">Previous week</span></Link>
        <ol className="grid flex-1 grid-cols-7 gap-1">
          {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((d) => {
            const n = week.filter((r) => r.day === d && r.source !== "walk_in" && isOpenReservation(r.status)).length;
            const noon = new Date(`${d}T12:00:00Z`);
            return (
              <li key={d}>
                <Link href={href(d)} aria-current={d === date ? "date" : undefined}
                  className={cn("block rounded-lg border px-1 py-2 text-center text-sm", d === date ? "border-char bg-char text-paper" : "border-line bg-paper hover:border-ash")}>
                  <span className="block">{d === today ? "Today" : new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }).format(noon)}</span>
                  <span className="tabular block text-lg leading-tight font-semibold">{noon.getUTCDate()}</span>
                  <span className={cn("tabular block text-xs", d !== date && "text-smoke")}>{n || "–"}<span className="sr-only"> open bookings</span></span>
                </Link>
              </li>
            );
          })}
        </ol>
        <Link href={href(addDays(date, 7))} className={cn(buttonClass("ghost"), "h-auto px-2")}><ChevronRight className="size-4" aria-hidden /><span className="sr-only">Next week</span></Link>
      </nav>

      {day.length === 0 ? (
        <EmptyState title="No reservations this day">Online bookings appear here right away. Add phone bookings with “New reservation”.</EmptyState>
      ) : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-paper">
            {day.map((r) => (
              <li key={r.id} className={cn("flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3", !isOpenReservation(r.status) && "text-smoke")}>
                <span className="tabular w-20 font-semibold">{formatClock(new Date(r.starts_at), timeZone)}</span>
                <Link href={`/admin/reservations/${r.id}`} className="min-w-44 flex-1 hover:text-ember">
                  <span className="font-medium">{r.guest_name}</span>, {guests(r.party_size)}
                  <span className="block text-sm text-smoke">
                    {[`Table ${(links.get(r.id) ?? []).map((t) => label.get(t) ?? "?").join(" + ")}${r.table_requested ? " (guest's choice)" : ""}`, formatUsPhone(r.guest_phone), r.notes && `“${r.notes}”`, r.staff_notes].filter(Boolean).join(" · ")}
                  </span>
                </Link>
                <ReservationBadge status={r.status} />
                <ReservationActions reservation={r} now={now.getTime()} />
              </li>
            ))}
          </ul>
      )}
      <Timeline
        reservations={onTables.map((r) => ({ ...r, tableIds: links.get(r.id) ?? [] }))}
        tables={tables.filter((t) => t.is_active || onTables.some((r) => links.get(r.id)?.includes(t.id)))}
        timeZone={timeZone}
        now={now}
      />
    </>
  );
}

export default streamed(ReservationsPage);
