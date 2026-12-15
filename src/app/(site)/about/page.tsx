import Link from "next/link";
import { JsonLd } from "@/components/site/json-ld";
import { MenuImage } from "@/components/site/menu-image";
import { Motion } from "@/components/site/motion";
import { RichText } from "@/components/site/rich-text";
import { getPublicMenu } from "@/server/public-menu";
import { breadcrumbJsonLd, pageMetadata, restaurantJsonLd } from "@/server/seo";

export const generateMetadata = () =>
  pageMetadata("/about", (r) => ({ title: "About us", description: `Meet ${r.name}: ${r.cuisine ? `${r.cuisine} food` : "food"} cooked with care in ${r.city}. How we cook, and how to visit.` }));

export default async function AboutPage() {
  const menu = await getPublicMenu();
  const photo = menu?.categories.flatMap((c) => c.items).find((i) => i.imagePath);
  return (
    <Motion>
      {menu && <JsonLd data={restaurantJsonLd(menu)} />}
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "About", path: "/about" }])} />
      <div className="mx-auto max-w-[88rem] px-5 sm:px-[5%] pt-14 pb-24">
        <h1 data-split className="max-w-4xl font-display text-6xl tracking-tight sm:text-7xl">About {menu?.location.name ?? "us"}</h1>
        <div className="mt-12 grid items-start gap-12 md:grid-cols-[1.4fr_1fr]">
          <div data-rise>
            <RichText source={menu?.location.website.about || "Our story is coming soon."} />
            <p className="mt-12 flex flex-wrap gap-x-8 gap-y-3 text-lg">
              <Link href="/menu" className="text-ember underline-offset-4 hover:underline">See the menu</Link>
              <Link href="/contact" className="text-ember underline-offset-4 hover:underline">Hours and directions</Link>
            </p>
          </div>
          {photo && <MenuImage path={photo.imagePath} alt={photo.imageAlt} name={photo.name} sizes="(min-width: 768px) 40vw, 100vw" className="aspect-[4/5] w-full rounded-3xl" />}
        </div>
      </div>
    </Motion>
  );
}
