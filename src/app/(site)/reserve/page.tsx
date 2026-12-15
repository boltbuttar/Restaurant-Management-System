import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/site/json-ld";
import { Motion } from "@/components/site/motion";
import { ReserveForm } from "@/components/site/reserve-form";
import { formatAddress, formatUsPhone } from "@/lib/format";
import { getPublicMenu } from "@/server/public-menu";
import { breadcrumbJsonLd, restaurantJsonLd } from "@/server/seo";

export const metadata: Metadata = {
  title: "Reserve a table in downtown Austin",
  description: "Book a table at Lumen Kitchen online. See free times right away, get an email confirmation, and change or cancel whenever you need.",
  alternates: { canonical: "/reserve" },
};

/** Static shell; only the free times are loaded live, in the browser. */
export default async function ReservePage() {
  const menu = await getPublicMenu();
  const l = menu?.location;
  if (!menu || !l?.reservations.enabled) {
    return (
      <div className="mx-auto max-w-2xl px-5 py-32 text-center">
        <h1 className="font-display text-5xl tracking-tight">Reserve a table</h1>
        <p className="mt-6 text-smoke">
          Online reservations are paused right now.{" "}
          {l?.phone ? <>Please call <a className="text-ember underline underline-offset-4" href={`tel:${l.phone}`}>{formatUsPhone(l.phone)}</a>.</> : "Please call us."}
        </p>
      </div>
    );
  }
  const a = formatAddress(l);
  return (
    <Motion>
      <JsonLd data={restaurantJsonLd(menu)} />
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Reserve a table", path: "/reserve" }])} />
      <div className="mx-auto max-w-6xl px-5 pt-14 pb-24">
        <h1 data-split className="font-display text-6xl tracking-tight sm:text-7xl">Reserve a table</h1>
        <p data-rise className="mt-4 mb-12 max-w-xl text-lg text-char/80">
          {a.street}, {a.cityLine}. Walk-ins are always welcome, too{l.onlineWaitlist && <>: if we&apos;re full, <Link href="/waitlist" className="text-ember underline underline-offset-4">join the waitlist</Link></>}.
        </p>
        <ReserveForm config={{ hours: menu.hours, closures: menu.closures, timeZone: l.timezone, rules: l.reservations, phone: l.phone }} />
      </div>
    </Motion>
  );
}
