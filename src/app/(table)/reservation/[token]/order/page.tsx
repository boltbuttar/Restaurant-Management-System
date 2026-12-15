import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { TableOrder } from "@/components/site/table-order";
import { formatDay, guests } from "@/domain/availability";
import { formatClock } from "@/domain/hours";
import { getPublicMenu } from "@/server/public-menu";
import { getGuestReservation } from "@/server/reservations";

export const metadata: Metadata = { title: "Pre-order for your reservation" };

export default function PreorderPage(props: PageProps<"/reservation/[token]/order">) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-[88rem] px-5 sm:px-[5%] py-24"><div className="h-80 animate-pulse rounded-3xl bg-ash/50" /></div>}>
      <Preorder {...props} />
    </Suspense>
  );
}

async function Preorder({ params }: PageProps<"/reservation/[token]/order">) {
  const { token } = await params;
  const [r, menu] = await Promise.all([getGuestReservation(token), getPublicMenu()]);
  if (!r || !menu) notFound();
  const at = new Date(r.starts_at);
  const back = `/reservation/${token}`;
  if (r.status !== "confirmed" || at <= new Date()) redirect(back);
  const tz = menu.location.timezone;

  return (
    <TableOrder
      source={{ kind: "preorder", token }}
      restaurant={menu.location.name}
      place={guests(r.party_size)}
      categories={menu.categories}
      timeZone={tz}
      canOrder
      submitLabel="Add to my reservation"
      sentMessage="added to your reservation."
      doneHref={back}
    >
      <div className="mx-auto max-w-[88rem] px-5 sm:px-[5%] pt-10 pb-8">
        <Link href={back} className="text-smoke hover:text-char">← Your reservation</Link>
        <h1 className="mt-3 font-display text-5xl tracking-tight sm:text-6xl">Order ahead</h1>
        <p className="mt-3 max-w-xl text-lg text-char/80">
          For {formatDay(at, tz)} at {formatClock(at, tz)}. We start cooking when you sit down, and you pay at the restaurant.
        </p>
      </div>
    </TableOrder>
  );
}
