import type { Metadata } from "next";
import { JsonLd } from "@/components/site/json-ld";
import { MenuBrowser } from "@/components/site/menu-browser";
import { Motion } from "@/components/site/motion";
import { OpenStatus } from "@/components/site/open-status";
import { getPublicMenu } from "@/server/public-menu";
import { breadcrumbJsonLd, menuJsonLd } from "@/server/seo";

export const metadata: Metadata = {
  title: "Menu · Order pickup online",
  description: "The full Lumen Kitchen menu with prices, allergens and dietary info. Order online for pickup in downtown Austin.",
  alternates: { canonical: "/menu" },
};

export default async function MenuPage() {
  const menu = await getPublicMenu();
  if (!menu) {
    return <p className="mx-auto max-w-2xl px-5 py-32 text-center text-smoke">The menu isn&apos;t available yet.</p>;
  }
  return (
    <Motion>
      <JsonLd data={menuJsonLd(menu)} />
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Menu", path: "/menu" }])} />
      <header className="mx-auto max-w-6xl px-5 pt-14 pb-8">
        <h1 data-split className="font-display text-6xl tracking-tight sm:text-7xl">Menu</h1>
        <div data-rise className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-smoke">
          <OpenStatus hours={menu.hours} closures={menu.closures} timeZone={menu.location.timezone} />
          <span>{menu.location.ordering.enabled ? "Order ahead for pickup" : "Online ordering is paused. Call us to order."}</span>
        </div>
      </header>
      <MenuBrowser categories={menu.categories} timeZone={menu.location.timezone} orderingEnabled={menu.location.ordering.enabled} />
    </Motion>
  );
}
