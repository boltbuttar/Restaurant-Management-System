import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { LiveRefresh } from "@/components/ops/live-refresh";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { can, requireStaff } from "@/server/auth";
import { getBookingSettings, getFloor } from "@/server/queries/reservations";
import { FloorView } from "./floor-view";

export const metadata: Metadata = { title: "Floor" };

async function FloorPage() {
  const staff = await requireStaff(...FRONT_ROLES);
  const [tables, { timeZone }] = await Promise.all([getFloor(staff.locationId), getBookingSettings(staff.locationId)]);
  const edit = can.editMenu(staff) && <ButtonLink href="/admin/floor/edit">Edit layout</ButtonLink>;
  return (
    <>
      <LiveRefresh topic={`floor:${staff.locationId}`} isPrivate />
      <PageHeader title="Floor" description="Updates by itself. Tap a table to see who's there and who's next." actions={edit} />
      {tables.length ? <FloorView tables={tables} timeZone={timeZone} serverNow={new Date().getTime()} /> : (
        <EmptyState title="No tables yet" action={edit}>Add your tables to take reservations.</EmptyState>
      )}
    </>
  );
}

export default streamed(FloorPage);
