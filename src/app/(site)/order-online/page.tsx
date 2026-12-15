import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { JsonLd } from "@/components/site/json-ld";
import { MenuImage } from "@/components/site/menu-image";
import { Motion } from "@/components/site/motion";
import { OpenStatus } from "@/components/site/open-status";
import { formatAddress, formatUsPhone } from "@/lib/format";
import { getPublicMenu } from "@/server/public-menu";
import { breadcrumbJsonLd, pageMetadata, restaurantJsonLd } from "@/server/seo";

export const generateMetadata = () =>
  pageMetadata("/order-online", (r) => ({ title: `Order food online for pickup in ${r.city}`, description: `Order from ${r.name} online and pick it up hot. No account needed, and you can follow your order live.` }));

export default async function OrderOnlinePage() {
  const menu = await getPublicMenu();
  const l = menu?.location;
  if (!menu || !l?.ordering.enabled) {
    return (
      <div className="mx-auto max-w-2xl px-5 py-32 text-center">
        <h1 className="font-display text-5xl tracking-tight">Order online</h1>
        <p className="mt-6 text-smoke">Online ordering is paused right now.{l?.phone && <> Please call <a className="text-ember underline underline-offset-4" href={`tel:${l.phone}`}>{formatUsPhone(l.phone)}</a>.</>}</p>
      </div>
    );
  }
  const a = formatAddress(l);
  const steps = [
    ["Choose your food", "Pick sizes, sides and extras. Sold-out dishes are marked, so there are no surprises."],
    ["Pick a time", `As soon as about ${l.ordering.leadMinutes} minutes, or schedule it up to ${l.ordering.horizonHours} hours ahead.`],
    ["Follow and collect", `Watch your order live and collect it at ${a.street}.`],
  ];
  return (
    <Motion>
      <JsonLd data={restaurantJsonLd(menu)} />
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Order online", path: "/order-online" }])} />
      <div className="mx-auto max-w-6xl px-5 pt-14 pb-24">
        <h1 data-split className="max-w-4xl font-display text-6xl tracking-tight sm:text-7xl">Order online, pick up hot.</h1>
        <div data-rise className="mt-8">
          <Link href="/menu" className="inline-flex h-14 items-center gap-2 rounded-full bg-ember px-8 text-lg font-medium text-white hover:bg-ember-dark">Start your order <ArrowRight className="size-5" aria-hidden /></Link>
          <OpenStatus hours={menu.hours} closures={menu.closures} timeZone={l.timezone} className="mt-5 block min-h-6 text-smoke" />
        </div>

        <h2 className="mt-20 font-display text-4xl tracking-tight">How it works</h2>
        <ol className="mt-8 grid gap-8 md:grid-cols-3">
          {steps.map(([title, body], i) => (
            <li key={title} data-reveal className="border-t border-char pt-5">
              <h3 className="text-xl font-medium"><span className="tabular text-ember">{i + 1}.</span> {title}</h3>
              <p className="mt-2 text-char/80">{body}</p>
            </li>
          ))}
        </ol>

        <h2 className="mt-20 font-display text-4xl tracking-tight">Start with a category</h2>
        <ul className="mt-8 grid grid-cols-2 gap-5 lg:grid-cols-4">
          {menu.categories.map((c) => (
            <li key={c.id} data-reveal>
              <Link href={`/menu/category/${c.slug}`} className="group block">
                <MenuImage path={c.items.find((i) => i.imagePath)?.imagePath ?? null} alt="" name={c.name} sizes="(min-width: 1024px) 25vw, 50vw" className="aspect-square w-full rounded-2xl" />
                <span className="mt-3 block text-lg font-medium group-hover:text-ember">{c.name}</span>
                <span className="text-sm text-smoke">{c.items.length} {c.items.length === 1 ? "dish" : "dishes"}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Motion>
  );
}
