import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { TableOrder } from "@/components/site/table-order";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { requireStaff } from "@/server/auth";
import { getPublicMenu } from "@/server/public-menu";
import { getReservation, getTables } from "@/server/queries/reservations";

export const metadata: Metadata = { title: "Take an order" };

/** Staff order for a table: the guest menu, full screen, outside the admin frame. */
export default function TakeOrderPage(props: PageProps<"/admin/floor/visit/[id]/order">) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-[88rem] px-5 sm:px-[5%] py-24"><div className="h-80 animate-pulse rounded-3xl bg-ash/50" /></div>}>
      <TakeOrder {...props} />
    </Suspense>
  );
}

async function TakeOrder({ params }: PageProps<"/admin/floor/visit/[id]/order">) {
  const staff = await requireStaff(...FRONT_ROLES);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [r, tables, menu] = await Promise.all([getReservation(staff.locationId, id), getTables(staff.locationId, true), getPublicMenu()]);
  if (!r || !menu) notFound();
  const back = `/admin/floor/visit/${id}`;
  if (r.status !== "seated") redirect(back);
  const place = `Table ${tables.filter((t) => r.tableIds.includes(t.id)).map((t) => t.label).join(" + ")}`;

  return (
    <TableOrder
      source={{ kind: "visit", id }}
      restaurant="Take order"
      place={place}
      categories={menu.categories}
      timeZone={menu.location.timezone}
      canOrder
      submitLabel="Send to the kitchen"
      sentMessage="sent to the kitchen."
      doneHref={back}
    >
      <div className="mx-auto max-w-[88rem] px-5 sm:px-[5%] pt-6">
        <h1 className="sr-only">Take an order for {place}</h1>
        <Link href={back} className="text-smoke hover:text-char">← {place}, {r.guest_name}</Link>
      </div>
    </TableOrder>
  );
}
