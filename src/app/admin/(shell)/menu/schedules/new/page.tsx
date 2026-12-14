import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/server/auth";
import { ScheduleForm } from "../schedule-form";
import { scheduleItems } from "../schedule-items";

export const metadata: Metadata = { title: "Add schedule" };

async function NewSchedulePage() {
  const staff = await requireStaff("owner", "manager");
  const items = await scheduleItems(staff.locationId);
  return (
    <>
      <PageHeader title="Add schedule" back={{ href: "/admin/menu/schedules", label: "Time-based pricing" }} />
      <ScheduleForm id={null} items={items} initial={{ name: "", weekdays: [1, 2, 3, 4, 5], startTime: "15:00", endTime: "18:00", isActive: true, prices: [] }} />
    </>
  );
}

export default streamed(NewSchedulePage);
