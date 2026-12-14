import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/ui";
import { centsToDecimalString } from "@/domain/money";
import { requireStaff } from "@/server/auth";
import { getSchedule } from "@/server/queries/menu";
import { ScheduleForm } from "../schedule-form";
import { scheduleItems } from "../schedule-items";

export const metadata: Metadata = { title: "Edit schedule" };

async function EditSchedulePage({ params }: PageProps<"/admin/menu/schedules/[id]">) {
  const staff = await requireStaff("owner", "manager");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [s, items] = await Promise.all([getSchedule(staff.locationId, id), scheduleItems(staff.locationId)]);
  return (
    <>
      <PageHeader title={s.name} back={{ href: "/admin/menu/schedules", label: "Time-based pricing" }} />
      <ScheduleForm
        key={s.updated_at}
        id={s.id}
        items={items}
        initial={{
          name: s.name,
          weekdays: s.weekdays,
          startTime: s.start_time.slice(0, 5),
          endTime: s.end_time.slice(0, 5),
          isActive: s.is_active,
          prices: s.prices.map((p) => ({ itemId: p.item_id, price: centsToDecimalString(p.price_cents) })),
        }}
      />
    </>
  );
}

export default streamed(EditSchedulePage);
