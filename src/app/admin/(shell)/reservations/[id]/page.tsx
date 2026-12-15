import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { streamed } from "@/components/admin/page-skeleton";
import { ReservationActions, ReservationBadge } from "@/components/admin/reservation-actions";
import { VisitOrderList } from "@/components/admin/visit-order-list";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { formatDay, guests } from "@/domain/availability";
import { formatClock, localDateKey } from "@/domain/hours";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { localClock } from "@/domain/schedule";
import { formatUsPhone } from "@/lib/format";
import { requireStaff } from "@/server/auth";
import { getBookingSettings, getReservation, getTables, getVisitOrders } from "@/server/queries/reservations";
import { ReservationForm } from "../reservation-form";

export const metadata: Metadata = { title: "Reservation" };

const SOURCE = { web: "Booked online", phone: "Added by staff", walk_in: "Walk-in" };

async function ReservationPage({ params }: PageProps<"/admin/reservations/[id]">) {
  const staff = await requireStaff(...FRONT_ROLES);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [r, settings, tables, orders] = await Promise.all([
    getReservation(staff.locationId, id), getBookingSettings(staff.locationId), getTables(staff.locationId, true), getVisitOrders(id),
  ]);
  if (!r) notFound();
  const tz = settings.timeZone;
  const at = new Date(r.starts_at);
  const { minutes } = localClock(at, tz);
  const date = localDateKey(at, tz);
  const stamp = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  const hasBill = r.status === "seated" || r.status === "completed";
  const editable = r.status === "pending" || r.status === "confirmed";

  return (
    <>
      <PageHeader
        title={r.guest_name}
        description={`${formatDay(at, tz)}, ${formatClock(at, tz)}, ${guests(r.party_size)}.${r.table_requested ? " The guest chose this table." : ""} ${SOURCE[r.source]} ${stamp(r.created_at)}.`}
        back={{ href: `/admin/reservations?date=${date}`, label: "Reservations" }}
        actions={<><ReservationBadge status={r.status} />{hasBill && <ButtonLink size="sm" href={`/admin/floor/visit/${id}`}>Open bill</ButtonLink>}<ReservationActions reservation={r} now={new Date().getTime()} /></>}
      />
      {editable ? (
        <ReservationForm
          key={r.updated_at}
          id={r.id}
          initial={{
            party: String(r.party_size),
            date,
            time: `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`,
            durationMinutes: String(Math.round((Date.parse(r.ends_at) - at.getTime()) / 60_000)),
            name: r.guest_name,
            email: r.guest_email ?? "",
            phone: formatUsPhone(r.guest_phone),
            notes: r.notes ?? "",
            staffNotes: r.staff_notes ?? "",
            tableIds: r.tableIds,
          }}
          tables={tables.filter((t) => t.is_active)}
          turnTimes={settings.rules.turnTimes}
        />
      ) : (
        <Card>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <Row label="Table">{r.tableIds.map((t) => tables.find((x) => x.id === t)?.label ?? "?").join(" + ")}</Row>
            <Row label="Contact">{[formatUsPhone(r.guest_phone), r.guest_email].filter(Boolean).join(", ") || "None given"}</Row>
            {r.notes && <Row label="Guest's note">{r.notes}</Row>}
            {r.staff_notes && <Row label="Staff note">{r.staff_notes}</Row>}
            {r.seated_at && <Row label="Seated">{stamp(r.seated_at)}</Row>}
            {r.completed_at && <Row label="Left">{stamp(r.completed_at)}</Row>}
            {r.cancelled_at && <Row label="Cancelled">{[stamp(r.cancelled_at), r.cancel_reason].filter(Boolean).join(": ")}</Row>}
          </dl>
        </Card>
      )}
      {orders.length > 0 && !hasBill && (
        <Card title="Pre-ordered food" className="mt-6">
          <VisitOrderList orders={orders} role={staff.role} timeZone={tz} />
        </Card>
      )}
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-smoke">{label}</dt>
      <dd className="mt-0.5 break-words">{children}</dd>
    </div>
  );
}

export default streamed(ReservationPage);
