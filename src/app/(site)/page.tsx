import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { JsonLd } from "@/components/site/json-ld";
import { MenuImage } from "@/components/site/menu-image";
import { Motion } from "@/components/site/motion";
import { OpenStatus } from "@/components/site/open-status";
import { weeklyHours } from "@/domain/hours";
import { formatCents } from "@/domain/money";
import { describeWindow } from "@/domain/schedule";
import { formatAddress, formatUsPhone } from "@/lib/format";
import { getPublicMenu } from "@/server/public-menu";
import { restaurantJsonLd } from "@/server/seo";

export const metadata: Metadata = {
  title: { absolute: "Lumen Kitchen | Texas comfort food in Austin · Order pickup online" },
  description: "Seasonal Texas comfort food on Lumen Way in downtown Austin. Order online for pickup, check today's hours and happy hour specials.",
  alternates: { canonical: "/" },
  openGraph: { type: "website", siteName: "Lumen Kitchen", locale: "en_US" },
};

export default async function HomePage() {
  const menu = await getPublicMenu();
  if (!menu) return <NotConfigured />;
  const { location: l } = menu;
  const featured = menu.categories.map((c) => c.items.find((i) => i.isAvailable)).filter((i) => i !== undefined).slice(0, 3);
  const specials = menu.categories.flatMap((c) => c.items).filter((i) => i.specials.length > 0);
  const addr = formatAddress(l);
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${l.name} ${addr.street} ${addr.cityLine}`)}`;

  return (
    <Motion>
      <JsonLd data={restaurantJsonLd(menu)} />

      {/* Hero: text is visible in the server HTML; GSAP only animates it in. */}
      <section className="relative overflow-hidden">
        {/* Decorative. Solid ember only where it can't sit behind text (contrast); a soft tint elsewhere. */}
        <div aria-hidden data-parallax className="pointer-events-none absolute -top-40 -right-48 size-[34rem] rounded-full bg-ember/12 xl:top-16 xl:-right-24 xl:size-[30rem] xl:bg-ember" />
        <div className="relative mx-auto max-w-6xl px-5 pt-20 pb-24 sm:pt-28 sm:pb-32">
          <p data-rise className="text-sm tracking-[0.2em] text-smoke uppercase">{l.city}, {l.region === "TX" ? "Texas" : l.region}</p>
          <h1 data-split className="mt-5 max-w-4xl font-display xl:max-w-3xl text-6xl leading-[0.95] tracking-tight sm:text-8xl">
            Texas comfort food, cooked with care.
          </h1>
          <p data-rise className="mt-8 max-w-xl text-lg text-char/80">
            Smoked, fried, and slow-simmered on Lumen Way. Order ahead and we&apos;ll have it hot at the counter.
          </p>
          <div data-rise className="mt-10 flex flex-wrap items-center gap-4">
            {l.ordering.enabled && (
              <Link href="/menu" className="inline-flex h-14 items-center gap-2 rounded-full bg-ember px-8 text-lg font-medium text-white hover:bg-ember-dark">
                Order pickup <ArrowRight className="size-5" aria-hidden />
              </Link>
            )}
            <Link href={l.reservations.enabled ? "/reserve" : "/menu"} className="inline-flex h-14 items-center rounded-full border border-char px-8 text-lg font-medium hover:bg-char hover:text-bone">
              {l.reservations.enabled ? "Reserve a table" : "See the menu"}
            </Link>
          </div>
          <OpenStatus hours={menu.hours} closures={menu.closures} timeZone={l.timezone} className="mt-8 block text-sm text-smoke" />
        </div>
      </section>

      {featured.length > 0 && (
        <section aria-labelledby="favorites" className="mx-auto max-w-6xl px-5 py-20">
          <div className="flex items-end justify-between gap-4">
            <h2 id="favorites" data-reveal className="font-display text-5xl tracking-tight">House favorites</h2>
            <Link href="/menu" className="hidden text-ember underline-offset-4 hover:underline sm:inline">Full menu</Link>
          </div>
          <ul className="mt-10 grid gap-8 sm:grid-cols-3">
            {featured.map((i) => (
              <li key={i.id} data-reveal>
                <Link href={`/menu/${i.slug}`} className="group block">
                  <div className="overflow-hidden rounded-2xl">
                    <MenuImage path={i.imagePath} alt={i.imageAlt} name={i.name} sizes="(min-width: 640px) 33vw, 100vw" className="aspect-[4/5] w-full transition-transform duration-500 group-hover:scale-[1.04]" />
                  </div>
                  <div className="mt-4 flex justify-between gap-4">
                    <h3 className="text-lg font-medium group-hover:text-ember">{i.name}</h3>
                    <span className="tabular">{formatCents(i.priceCents)}</span>
                  </div>
                  <p className="mt-1 text-sm text-smoke">{i.categoryName}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {specials.length > 0 && (
        <section aria-labelledby="specials" className="bg-char text-bone">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 md:grid-cols-[1fr_1.2fr]">
            <div data-reveal>
              <p className="text-sm tracking-[0.2em] text-ember uppercase">{specials[0].specials[0].name}</p>
              <h2 id="specials" className="mt-3 font-display text-5xl tracking-tight">Happy hour prices.</h2>
              <p className="mt-4 text-bone/70">{describeWindow(specials[0].specials[0].window)}. Prices apply automatically when you order.</p>
            </div>
            <ul className="divide-y divide-bone/15">
              {specials.map((i) => (
                <li key={i.id} data-reveal className="flex items-baseline justify-between gap-4 py-4">
                  <Link href={`/menu/${i.slug}`} className="text-lg hover:text-ember">{i.name}</Link>
                  <span className="tabular">
                    <s className="mr-3 text-bone/45">{formatCents(i.priceCents)}</s>
                    {formatCents(i.specials[0].priceCents)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <section id="visit" aria-labelledby="visit-h" className="mx-auto grid max-w-6xl scroll-mt-20 gap-12 px-5 py-20 md:grid-cols-2">
        <div data-reveal>
          <h2 id="visit-h" className="font-display text-5xl tracking-tight">Come by.</h2>
          <address className="mt-6 text-lg not-italic">
            {addr.street}<br />{addr.cityLine}
            {l.phone && <><br /><a href={`tel:${l.phone}`} className="text-ember underline-offset-4 hover:underline">{formatUsPhone(l.phone)}</a></>}
          </address>
          <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex items-center gap-2 text-ember underline-offset-4 hover:underline">
            Get directions <ArrowRight className="size-4" aria-hidden /><span className="sr-only">(opens Google Maps)</span>
          </a>
        </div>
        <div data-reveal>
          <h3 className="text-sm tracking-[0.18em] text-smoke uppercase">Hours</h3>
          <dl className="mt-4 divide-y divide-ash border-y border-ash">
            {weeklyHours(menu.hours).map((d) => (
              <div key={d.day} className="flex justify-between py-3">
                <dt>{d.day}</dt>
                <dd className="tabular text-char/80">{d.ranges.length ? d.ranges.join(", ") : "Closed"}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </Motion>
  );
}

function NotConfigured() {
  return (
    <section className="mx-auto max-w-2xl px-5 py-32 text-center">
      <h1 className="font-display text-6xl tracking-tight">Lumen Kitchen</h1>
      <p className="mt-6 text-smoke">The site isn&apos;t connected to its database yet. Follow the setup steps in README.md.</p>
    </section>
  );
}
