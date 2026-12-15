import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/server/auth";
import { getToday } from "@/server/queries/reports";
import { getHoursAndClosures } from "@/server/queries/settings";
import { Closures } from "./closures";
import { HoursForm } from "./hours-form";

export const metadata: Metadata = { title: "Hours & holidays" };

async function HoursPage() {
  const staff = await requireStaff("owner", "manager");
  const { today } = await getToday(staff.locationId);
  const { hours, closures } = await getHoursAndClosures(staff.locationId, today);
  return (
    <>
      <PageHeader title="Hours & holidays" description="Used for the website, pickup times, reservations and search results." />
      <div className="space-y-6">
        <HoursForm initial={{ rows: hours.map((h) => ({ weekday: h.weekday, opensAt: h.opens_at.slice(0, 5), closesAt: h.closes_at.slice(0, 5) })) }} />
        <Closures today={today} closures={closures.map((c) => ({ id: c.id, date: c.closed_on, reason: c.reason }))} />
      </div>
    </>
  );
}

export default streamed(HoursPage);
