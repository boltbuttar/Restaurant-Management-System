import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { LiveRefresh } from "@/components/ops/live-refresh";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { can, requireStaff } from "@/server/auth";
import { getWaitLoad } from "@/server/dine-in";
import { getBookingSettings, getFloor, getWaitlist } from "@/server/queries/reservations";
import { FloorView } from "./floor-view";

export const metadata: Metadata = { title: "Floor" };

async function FloorPage() {
  const staff = await requireStaff(...FRONT_ROLES);
  const [tables, settings, waitlist, load] = await Promise.all([
    getFloor(staff.locationId), getBookingSettings(staff.locationId), getWaitlist(staff.locationId), getWaitLoad(staff.locationId),
  ]);
  const edit = can.editMenu(staff) && <ButtonLink href="/admin/floor/edit">Edit layout</ButtonLink>;
  return (
    <>
      <LiveRefresh topic={`floor:${staff.locationId}`} isPrivate />
      <PageHeader title="Floor" description="Updates by itself. Tap a table to seat guests, see their bill, or see who's next." actions={<>{can.editMenu(staff) && <ButtonLink href="/admin/floor/qr">QR codes</ButtonLink>}{edit}</>} />
      {tables.length ? 
        <FloorView
          tables={tables}
          waitlist={waitlist}
          load={load}
          turnTimes={settings.rules.turnTimes}
          restaurant={settings.name}
          timeZone={settings.timeZone}
          serverNow={new Date().getTime()}
        />
      : (
        <EmptyState title="No tables yet" action={edit}>Add your tables to take reservations.</EmptyState>
      )}
    </>
  );
}

export default streamed(FloorPage);
