import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { PageHeader } from "@/components/ui";
import { localDateKey } from "@/domain/hours";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { requireStaff } from "@/server/auth";
import { getBookingSettings, getTables } from "@/server/queries/reservations";
import { ReservationForm } from "../reservation-form";

export const metadata: Metadata = { title: "New reservation" };

async function NewReservationPage({ searchParams }: PageProps<"/admin/reservations/new">) {
  const staff = await requireStaff(...FRONT_ROLES);
  const [sp, settings, tables] = await Promise.all([searchParams, getBookingSettings(staff.locationId), getTables(staff.locationId)]);
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : localDateKey(new Date(), settings.timeZone);
  const table = tables.find((t) => t.id === sp.table);
  return (
    <>
      <PageHeader title="New reservation" back={{ href: `/admin/reservations?date=${date}`, label: "Reservations" }} />
      <ReservationForm
        key={`${date}:${table?.id}`}
        id={null}
        initial={{ party: "2", date, time: "18:00", durationMinutes: "", name: "", email: "", phone: "", notes: "", staffNotes: "", tableIds: table ? [table.id] : [] }}
        tables={tables}
        turnTimes={settings.rules.turnTimes}
      />
    </>
  );
}

export default streamed(NewReservationPage);
