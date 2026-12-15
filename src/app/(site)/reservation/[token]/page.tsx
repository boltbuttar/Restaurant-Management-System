import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Preorders } from "@/components/site/preorders";
import { ManageReservation } from "@/components/site/manage-reservation";
import { formatDay, guests } from "@/domain/availability";
import { formatClock } from "@/domain/hours";
import { formatAddress, formatUsPhone } from "@/lib/format";
import { getPreorders } from "@/server/dine-in";
import { getPublicMenu } from "@/server/public-menu";
import { getGuestReservation, type GuestReservation } from "@/server/reservations";

export const metadata: Metadata = {
  title: "Your reservation",
  robots: { index: false, follow: false },
  referrer: "no-referrer", // the URL is the guest's access token
};

export default function ReservationPage(props: PageProps<"/reservation/[token]">) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-2xl px-5 py-24"><div className="h-80 animate-pulse rounded-3xl bg-ash/50" /></div>}>
      <Reservation {...props} />
    </Suspense>
  );
}

function headline(r: GuestReservation, first: string): { title: string; note: string } {
  switch (r.status) {
    case "pending":
      return { title: "We got your request.", note: `Thanks, ${first}. We're holding a table and will email you as soon as we've confirmed it.` };
    case "confirmed":
      return { title: "Your table is booked.", note: `See you soon, ${first}. Your confirmation is on its way by email.` };
    case "cancelled":
      return { title: "This reservation is cancelled.", note: "Your table has been released." };
    case "no_show":
      return { title: "We missed you.", note: "This reservation has passed. Please call us if you're still on your way." };
    default:
      return { title: "Enjoy your meal.", note: `Thanks for coming, ${first}.` };
  }
}

async function Reservation({ params }: PageProps<"/reservation/[token]">) {
  const { token } = await params;
  const [r, menu] = await Promise.all([getGuestReservation(token), getPublicMenu()]);
  if (!r || !menu) notFound();
  const preorders = r.status === "confirmed" ? await getPreorders(token) : [];
  const l = menu.location;
  const at = new Date(r.starts_at);
  const { title, note } = headline(r, r.guest_name.split(" ")[0]);
  const upcoming = (r.status === "pending" || r.status === "confirmed") && at > new Date();
  const a = formatAddress(l);

  return (
    <div className="mx-auto max-w-3xl px-5 py-12 sm:py-16">
      <p className="text-sm tracking-[0.18em] text-smoke uppercase">{l.name}</p>
      <h1 className="mt-2 font-display text-5xl tracking-tight sm:text-6xl">{title}</h1>
      <p className="mt-4 text-lg text-char/80">{note}</p>

      <dl className={`mt-10 grid gap-x-8 gap-y-5 rounded-3xl bg-paper p-6 sm:grid-cols-2 ${r.status === "cancelled" ? "text-smoke line-through" : ""}`}>
        <Detail label="When">{formatDay(at, l.timezone)}<br />{formatClock(at, l.timezone)}</Detail>
        <Detail label="Who">{guests(r.party_size)}<br />{r.guest_name}</Detail>
        {r.table && <Detail label="Your table">Table {r.table}</Detail>}
        <Detail label="Where">{a.street}<br />{a.cityLine}</Detail>
        {r.notes && <Detail label="Your note">{r.notes}</Detail>}
      </dl>

      {upcoming ? (
        <ManageReservation
          token={token}
          reservation={{ party: r.party_size, at: at.toISOString(), notes: r.notes ?? "", table: r.table }}
          config={{ hours: menu.hours, closures: menu.closures, timeZone: l.timezone, rules: l.reservations, phone: l.phone }}
          canChange={l.reservations.enabled}
        />
      ) : (
        l.reservations.enabled && (
          <Link href="/reserve" className="mt-8 inline-flex h-12 items-center rounded-full bg-ember px-6 font-medium text-white hover:bg-ember-dark">Book another table</Link>
        )
      )}

      {upcoming && r.status === "confirmed" && <Preorders token={token} orders={preorders} />}

      <p className="mt-10 text-sm text-smoke">
        {l.phone && <>Questions? Call <a className="text-ember underline-offset-4 hover:underline" href={`tel:${l.phone}`}>{formatUsPhone(l.phone)}</a>. </>}
        Keep this page&apos;s link private: anyone who has it can change your booking.
      </p>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-smoke">{label}</dt>
      <dd className="mt-1 text-lg break-words">{children}</dd>
    </div>
  );
}
