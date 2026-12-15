import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { localDateKey } from "@/domain/hours";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { can, requireStaff } from "@/server/auth";
import { getCategories, getItemList, getModifierGroups, getSchedules } from "@/server/queries/menu";
import { getBookingSettings, listReservations } from "@/server/queries/reservations";

export const metadata: Metadata = { title: "Overview" };

/**
 * Overview: today's reservations and menu health. Revenue and top sellers
 * arrive with reports (Phase 6).
 */
async function OverviewPage({ searchParams }: PageProps<"/admin">) {
  const staff = await requireStaff();
  const [{ denied }, categories, items, groups, schedules] = await Promise.all([
    searchParams,
    getCategories(staff.locationId),
    getItemList(staff.locationId),
    getModifierGroups(staff.locationId),
    getSchedules(staff.locationId),
  ]);
  const booked = FRONT_ROLES.includes(staff.role) ? await todaysBookings(staff.locationId) : null;
  const soldOut = items.filter((i) => !i.is_available);
  const noPhoto = items.filter((i) => !i.image_path).length;

  return (
    <>
      <PageHeader title={`Hi, ${staff.displayName.split(" ")[0]}`} description="Here's how today looks." />
      {denied && (
        <p role="alert" className="mb-6 rounded-lg bg-warn/10 px-4 py-3 text-sm text-warn">
          Your role doesn&apos;t have access to that page.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {booked && <Stat label="Reservations today" value={booked.count} href="/admin/reservations" />}
        {booked && <Stat label="Reserved guests today" value={booked.covers} href="/admin/floor" />}
        <Stat label="Menu items" value={items.length} href="/admin/menu" />
        <Stat label="Sold out" value={soldOut.length} href="/admin/menu" tone={soldOut.length ? "warn" : undefined} />
        <Stat label="Categories" value={categories.length} href={can.editMenu(staff) ? "/admin/menu/categories" : undefined} />
        <Stat label="Active schedules" value={schedules.filter((s) => s.is_active).length} href={can.editMenu(staff) ? "/admin/menu/schedules" : undefined} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Sold out right now">
          {soldOut.length === 0 ? (
            <p className="text-sm text-smoke">Everything is available.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {soldOut.slice(0, 10).map((i) => (
                <li key={i.id}>{i.name}</li>
              ))}
            </ul>
          )}
        </Card>
        {can.editMenu(staff) && (
          <Card title="Menu checklist">
            <ul className="space-y-2 text-sm">
              <Check done={noPhoto === 0}>
                {noPhoto === 0 ? "Every item has a photo" : `${noPhoto} item${noPhoto === 1 ? "" : "s"} without a photo (photos sell)`}
              </Check>
              <Check done={groups.length > 0}>Modifier groups set up ({groups.length})</Check>
              <Check done={items.some((i) => i.dietary_tags.length > 0)}>Dietary tags added</Check>
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}

async function todaysBookings(locationId: string) {
  const { timeZone } = await getBookingSettings(locationId);
  const rows = (await listReservations(locationId, localDateKey(new Date(), timeZone), 1, timeZone))
    .filter((r) => r.source !== "walk_in" && r.status !== "cancelled" && r.status !== "no_show");
  return { count: rows.length, covers: rows.reduce((n, r) => n + r.party_size, 0) };
}

function Stat({ label, value, href, tone }: { label: string; value: number; href?: string; tone?: "warn" }) {
  const body = (
    <>
      <p className="text-sm text-smoke">{label}</p>
      <p className={`tabular mt-1 text-3xl font-semibold ${tone === "warn" ? "text-warn" : ""}`}>{value}</p>
    </>
  );
  const cls = "block rounded-xl border border-line bg-paper p-5";
  return href ? (
    <Link href={href} className={`${cls} hover:border-ash`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function Check({ done, children }: { done: boolean; children: React.ReactNode }) {
  return (
    <li className="flex gap-2">
      <span aria-hidden className={done ? "text-ok" : "text-smoke"}>{done ? "✓" : "○"}</span>
      <span className="sr-only">{done ? "Done:" : "To do:"}</span>
      {children}
    </li>
  );
}

export default streamed(OverviewPage);
