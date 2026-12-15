import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { ButtonLink, PageHeader } from "@/components/ui";
import { readReservationRules, turnMinutes } from "@/domain/availability";
import { requireStaff } from "@/server/auth";
import { readDineIn } from "@/server/public-menu";
import { getLocation } from "@/server/queries/settings";
import { RulesForm } from "./rules-form";

export const metadata: Metadata = { title: "Reservation settings" };

async function ReservationSettingsPage() {
  const staff = await requireStaff("owner");
  const l = await getLocation(staff.locationId);
  const { turnTimes, ...r } = readReservationRules(l.settings);
  const turn = (party: number) => String(turnMinutes(turnTimes, party));
  return (
    <>
      <PageHeader title="Reservations" description="Existing bookings keep their times." actions={<ButtonLink href="/admin/floor/edit">Edit tables and layout</ButtonLink>} />
      <RulesForm
        initial={{
          enabled: r.enabled, onlineWaitlist: readDineIn(l.settings).onlineWaitlist, leadMinutes: String(r.leadMinutes), horizonDays: String(r.horizonDays),
          slotMinutes: String(r.slotMinutes), autoConfirmMaxParty: String(r.autoConfirmMaxParty), maxCoversPerSlot: String(r.maxCoversPerSlot),
          lastSeatingMinutes: String(r.lastSeatingMinutes), turn2: turn(2), turn4: turn(4), turn6: turn(6),
        }}
      />
    </>
  );
}

export default streamed(ReservationSettingsPage);
