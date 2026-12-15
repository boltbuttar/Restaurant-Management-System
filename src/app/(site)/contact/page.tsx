import Link from "next/link";
import { HoursList } from "@/components/site/hours-list";
import { JsonLd } from "@/components/site/json-ld";
import { MapEmbed } from "@/components/site/map-embed";
import { Motion } from "@/components/site/motion";
import { OpenStatus } from "@/components/site/open-status";
import { directionsUrl, formatAddress, formatUsPhone, mapQuery } from "@/lib/format";
import { getPublicMenu } from "@/server/public-menu";
import { breadcrumbJsonLd, pageMetadata, restaurantJsonLd } from "@/server/seo";

export const generateMetadata = () =>
  pageMetadata("/contact", (r) => ({ title: "Contact, hours and directions", description: `Call, email or visit ${r.name} in ${r.city}. Opening hours, address and directions.` }));

const link = "text-ember underline-offset-4 hover:underline";

export default async function ContactPage() {
  const menu = await getPublicMenu();
  if (!menu) return <h1 className="px-5 py-32 text-center font-display text-5xl">Contact</h1>;
  const l = menu.location;
  const a = formatAddress(l);
  return (
    <Motion>
      <JsonLd data={restaurantJsonLd(menu)} />
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Contact", path: "/contact" }])} />
      <div className="mx-auto max-w-[88rem] px-5 sm:px-[5%] pt-14 pb-24">
        <h1 data-split className="font-display text-6xl tracking-tight sm:text-7xl">Contact</h1>
        <OpenStatus hours={menu.hours} closures={menu.closures} timeZone={l.timezone} className="mt-4 block min-h-6 text-smoke" />
        <div className="mt-12 grid items-start gap-14 md:grid-cols-2">
          <div className="space-y-10">
            <address className="space-y-4 text-xl not-italic">
              {l.phone && <p><a href={`tel:${l.phone}`} className={`font-display text-4xl ${link}`}>{formatUsPhone(l.phone)}</a></p>}
              {l.email && <p><a href={`mailto:${l.email}`} className={link}>{l.email}</a></p>}
              <p>{l.name}<br />{a.street}<br />{a.cityLine}</p>
              <p><a href={directionsUrl(l)} target="_blank" rel="noopener noreferrer" className={link}>Get directions<span className="sr-only"> (opens Google Maps)</span></a></p>
            </address>
            <section aria-labelledby="hours-h">
              <h2 id="hours-h" className="mb-4 font-display text-3xl tracking-tight">Hours</h2>
              <HoursList hours={menu.hours} />
            </section>
            <p className="text-smoke">
              Planning a visit? {l.reservations.enabled && <><Link href="/reserve" className="text-ember underline underline-offset-4">Reserve a table</Link> or </>}<Link href="/order-online" className="text-ember underline underline-offset-4">order for pickup</Link>. For allergies or a question about an order, please call: it&apos;s the fastest way to reach us.
            </p>
          </div>
          <MapEmbed query={mapQuery(l)} directionsUrl={directionsUrl(l)} />
        </div>
      </div>
    </Motion>
  );
}
