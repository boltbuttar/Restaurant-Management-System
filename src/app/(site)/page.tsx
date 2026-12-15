import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { HoursList } from "@/components/site/hours-list";
import { JsonLd } from "@/components/site/json-ld";
import { MenuImage } from "@/components/site/menu-image";
import { Motion } from "@/components/site/motion";
import { OpenStatus } from "@/components/site/open-status";
import { Plate, Plates, Wall } from "@/components/site/wall";
import { formatCents } from "@/domain/money";
import { describeWindow } from "@/domain/schedule";
import { directionsUrl, formatAddress, formatUsPhone } from "@/lib/format";
import { getTestimonials } from "@/server/public-content";
import { getPublicMenu, type PublicItem } from "@/server/public-menu";
import { pageMetadata, restaurantJsonLd } from "@/server/seo";

export const generateMetadata = () =>
  pageMetadata("/", (r) => ({
    absolute: true,
    title: `${r.name} | ${r.cuisine ? `${r.cuisine} restaurant` : "Restaurant"} in ${r.city} · Order pickup online`,
    description: `${r.menu?.location.website.intro || r.menu?.location.website.headline || ""} Order online for pickup, reserve a table and check today's hours.`.trim(),
  }));

export default async function HomePage() {
  const [menu, testimonials] = await Promise.all([getPublicMenu(), getTestimonials()]);
  if (!menu) return <NotConfigured />;
  const { location: l } = menu;
  const items = menu.categories.flatMap((c) => c.items);
  const featured = menu.categories.map((c) => c.items.find((i) => i.isAvailable)).filter((i) => i !== undefined).slice(0, 5);
  const specials = items.filter((i) => i.specials.length > 0);
  const plates = pickPlates(items);
  const addr = formatAddress(l);
  const mapsUrl = directionsUrl(l);

  return (
    <Motion>
      <JsonLd data={restaurantJsonLd(menu)} />

      {/* Text is visible in the server HTML; GSAP only animates it in. */}
      <Wall timeZone={l.timezone} plates={plates.length > 0 && (
        <Plates>
          {plates.map((i, n) => (
            <Plate key={i.id} place={(["main", "above", "below"] as const)[n]}>
              <MenuImage path={i.imagePath} alt={i.imageAlt} name={i.name} priority={n === 0} sizes={n === 0 ? "(min-width: 900px) 36vw, 72vw" : "(min-width: 900px) 18vw, 36vw"} className="size-full" />
            </Plate>
          ))}
        </Plates>
      )}>
        <h1 data-split className="font-display text-[clamp(2.9rem,6.2vw,5.9rem)] leading-[1.06] tracking-tight">{l.website.headline}</h1>
        {l.website.intro && <p data-rise className="mt-7 max-w-[34ch] text-xl">{l.website.intro}</p>}
        <div data-rise className="mt-8 flex flex-wrap items-center gap-3">
          {l.ordering.enabled && (
            <Link href="/menu" className="inline-flex h-14 items-center bg-char px-8 text-lg font-medium text-cream hover:bg-ember">Order pickup</Link>
          )}
          <Link href={l.reservations.enabled ? "/reserve" : "/menu"} className="inline-flex h-14 items-center border border-current px-8 text-lg font-medium hover:bg-char hover:text-cream">
            {l.reservations.enabled ? "Reserve a table" : "See the menu"}
          </Link>
        </div>
        <OpenStatus hours={menu.hours} closures={menu.closures} timeZone={l.timezone} className="mt-6 block" />
      </Wall>

      {featured.length > 0 && (
        <section aria-labelledby="favorites" className="mx-auto flex max-w-[88rem] flex-wrap items-center gap-x-[6%] gap-y-14 px-5 py-24 sm:px-[5%]">
          <div data-reveal className="min-w-0 flex-[1_1_20rem]">
            <h2 id="favorites" className="font-display text-5xl leading-[1.08] tracking-tight sm:text-6xl">A taste of the menu</h2>
            <p className="mt-5 max-w-[36ch] text-lg">{items.length} dishes, with prices, allergens and dietary info for every one.</p>
            <Link href="/menu" className="mt-7 inline-flex h-14 items-center border border-char px-8 text-lg font-medium hover:bg-char hover:text-cream">See the full menu</Link>
          </div>
          <div data-reveal className="max-w-[38rem] min-w-0 flex-[1_1_24rem]">
            <div className="-rotate-[1.6deg] bg-paper p-7 shadow-[34px_44px_60px_rgb(74_52_32/0.34),0_2px_5px_rgb(74_52_32/0.2)] sm:p-14">
              <p className="border-b border-ash pb-5 text-center font-display text-3xl">{l.name}</p>
              <ul className="mt-3">
                {featured.map((i) => (
                  <li key={i.id}>
                    <Link href={`/menu/${i.slug}`} className="group block py-3.5">
                      <span className="flex justify-between gap-5">
                        <h3 className="font-display text-2xl group-hover:text-ember">{i.name}</h3>
                        <span className="tabular pt-1">{formatCents(i.priceCents)}</span>
                      </span>
                      {i.description && <span className="line-clamp-2 text-smoke">{i.description}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {specials.length > 0 && (
        <section aria-labelledby="specials" className="bg-char text-cream">
          <div className="mx-auto grid max-w-[88rem] gap-10 px-5 py-24 sm:px-[5%] md:grid-cols-[1fr_1.2fr]">
            <div data-reveal>
              <h2 id="specials" className="font-display text-5xl leading-[1.08] tracking-tight sm:text-6xl">{specials[0].specials[0].name}</h2>
              <p className="mt-4 text-cream/70">{describeWindow(specials[0].specials[0].window)}. Prices apply automatically when you order.</p>
            </div>
            <ul className="divide-y divide-cream/15">
              {specials.map((i) => (
                <li key={i.id} data-reveal className="flex items-baseline justify-between gap-4 py-4">
                  <Link href={`/menu/${i.slug}`} className="text-lg hover:text-ember-light">{i.name}</Link>
                  <span className="tabular">
                    <s className="mr-3 text-cream/65">{formatCents(i.priceCents)}</s>
                    {formatCents(i.specials[0].priceCents)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {testimonials.length > 0 && (
        <section aria-labelledby="guests" className="mx-auto max-w-[88rem] px-5 py-24 sm:px-[5%]">
          <h2 id="guests" data-reveal className="font-display text-5xl leading-[1.08] tracking-tight sm:text-6xl">What guests say</h2>
          <ul className="mt-10 grid gap-x-10 gap-y-12 md:grid-cols-2">
            {testimonials.map((t) => (
              <li key={t.id} data-reveal>
                <figure className="border-t border-char pt-6">
                  <blockquote className="font-display text-2xl leading-snug sm:text-3xl">“{t.quote}”</blockquote>
                  <figcaption className="mt-4 text-smoke">{t.author}{t.source && `, ${t.source}`}</figcaption>
                </figure>
              </li>
            ))}
          </ul>
          {l.website.googleUrl && <a href={l.website.googleUrl} target="_blank" rel="noopener noreferrer" className="mt-10 inline-flex items-center gap-2 text-ember underline-offset-4 hover:underline">Read more or leave a review on Google <ArrowRight className="size-4" aria-hidden /></a>}
        </section>
      )}

      {l.reservations.enabled && (
        <section aria-labelledby="room" className="relative flex min-h-[40rem] items-end overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element -- already the right size */}
          <img src="/rooms/main-room.webp" alt="The dining room, set for the evening" width={1024} height={640} loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover sepia-[0.25] saturate-[0.85]" />
          <div aria-hidden className="absolute inset-0 bg-linear-to-t from-[rgb(34_22_14/0.9)] via-[rgb(34_22_14/0.45)] to-transparent" />
          <div className="relative mx-auto flex w-full max-w-[88rem] flex-wrap items-end justify-between gap-6 px-5 py-14 text-cream sm:px-[5%]">
            <h2 id="room" className="max-w-[14ch] font-display text-5xl leading-[1.08] tracking-tight sm:text-6xl">Find the corner that feels like yours</h2>
            <Link href="/reserve" className="inline-flex h-14 items-center bg-cream px-8 text-lg font-medium text-char hover:bg-bone">Choose your table</Link>
          </div>
        </section>
      )}

      <section id="visit" aria-labelledby="visit-h" className="mx-auto grid max-w-[88rem] scroll-mt-20 gap-12 px-5 py-24 sm:px-[5%] md:grid-cols-2">
        <div data-reveal>
          <h2 id="visit-h" className="font-display text-5xl leading-[1.08] tracking-tight sm:text-6xl">Come by.</h2>
          <address className="mt-6 text-lg not-italic">
            {addr.street}<br />{addr.cityLine}
            {l.phone && <><br /><a href={`tel:${l.phone}`} className="text-ember underline-offset-4 hover:underline">{formatUsPhone(l.phone)}</a></>}
          </address>
          <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex items-center gap-2 text-ember underline-offset-4 hover:underline">
            Get directions <ArrowRight className="size-4" aria-hidden /><span className="sr-only">(opens Google Maps)</span>
          </a>
        </div>
        <div data-reveal>
          <h3 className="font-display text-3xl">Hours</h3>
          <div className="mt-4"><HoursList hours={menu.hours} /></div>
        </div>
      </section>
    </Motion>
  );
}

/**
 * The dishes on the hero's plates. These three photos crop well into a circle;
 * when one is off the menu or has no photo, another dish with a photo steps in.
 */
const PLATES = ["pappardelle-ragu", "espresso", "caprese"];
function pickPlates(items: PublicItem[]) {
  const withPhoto = items.filter((i) => i.imagePath && i.isAvailable);
  const wanted = PLATES.map((slug) => withPhoto.find((i) => i.slug === slug)).filter((i) => i !== undefined);
  return [...wanted, ...withPhoto.filter((i) => !wanted.includes(i))].slice(0, 3);
}

function NotConfigured() {
  return (
    <section className="mx-auto max-w-2xl px-5 py-32 text-center">
      <h1 className="font-display text-6xl tracking-tight">Almost ready</h1>
      <p className="mt-6 text-smoke">The site isn&apos;t connected to its database yet. Follow the setup steps in README.md.</p>
    </section>
  );
}
