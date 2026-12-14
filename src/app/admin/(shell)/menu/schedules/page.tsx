import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import Link from "next/link";
import { Badge, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { describeWindow } from "@/domain/schedule";
import { requireStaff } from "@/server/auth";
import { getSchedules } from "@/server/queries/menu";

export const metadata: Metadata = { title: "Time-based pricing" };

async function SchedulesPage() {
  const staff = await requireStaff("owner", "manager");
  const schedules = await getSchedules(staff.locationId);
  return (
    <>
      <PageHeader
        title="Time-based pricing"
        description="Happy hour and other specials: items get a different price on set days and times (restaurant's local time)."
        actions={
          <ButtonLink href="/admin/menu/schedules/new" variant="primary">
            Add schedule
          </ButtonLink>
        }
      />
      {schedules.length === 0 ? (
        <EmptyState title="No schedules yet">Create a happy hour, a lunch special or a late-night menu.</EmptyState>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-paper">
          {schedules.map((s) => (
            <li key={s.id}>
              <Link href={`/admin/menu/schedules/${s.id}`} className="block px-4 py-3 hover:bg-mist/60">
                <p className="font-medium">
                  {s.name} {!s.is_active && <Badge>Paused</Badge>}
                </p>
                <p className="text-sm text-smoke">
                  {describeWindow({ weekdays: s.weekdays, start: s.start_time, end: s.end_time })} · {s.prices.length} special price
                  {s.prices.length === 1 ? "" : "s"}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default streamed(SchedulesPage);
