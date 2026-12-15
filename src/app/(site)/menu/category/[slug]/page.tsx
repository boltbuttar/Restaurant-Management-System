import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { JsonLd } from "@/components/site/json-ld";
import { MenuBrowser } from "@/components/site/menu-browser";
import { formatTime12h } from "@/domain/schedule";
import { getPublicMenu } from "@/server/public-menu";
import { breadcrumbJsonLd, pageMetadata } from "@/server/seo";

type Props = PageProps<"/menu/category/[slug]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const c = (await getPublicMenu())?.categories.find((x) => x.slug === slug);
  if (!c) return { title: "Not found" };
  return pageMetadata(`/menu/category/${c.slug}`, (r) => ({
    title: `${c.name} in ${r.city}`,
    description: `${c.description ? `${c.description} ` : ""}${c.items.slice(0, 4).map((i) => i.name).join(", ")} and more from ${r.name}. See prices and order for pickup.`.slice(0, 300),
  }));
}

/** One page per category, for people searching "burgers in Austin". */
export default function CategoryPage({ params }: Props) {
  return (
    <Suspense fallback={<div className="mx-auto h-[70vh] max-w-[88rem] px-5 sm:px-[5%] pt-14"><div className="h-16 w-72 animate-pulse rounded-2xl bg-ash/50" /></div>}>
      <Category params={params} />
    </Suspense>
  );
}

async function Category({ params }: { params: Props["params"] }) {
  const { slug } = await params;
  const menu = await getPublicMenu();
  const c = menu?.categories.find((x) => x.slug === slug);
  if (!menu || !c) notFound();
  return (
    <>
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Menu", path: "/menu" }, { name: c.name, path: `/menu/category/${c.slug}` }])} />
      <header className="mx-auto max-w-[88rem] px-5 sm:px-[5%] pt-14 pb-4">
        <nav aria-label="Breadcrumb" className="text-sm text-smoke"><Link href="/menu" className="hover:text-ember">Menu</Link> <span aria-hidden>/</span> <span aria-current="page">{c.name}</span></nav>
        <h1 className="mt-4 font-display text-6xl tracking-tight sm:text-7xl">{c.name}</h1>
        {c.description && <p className="mt-4 max-w-2xl text-lg text-char/80">{c.description}</p>}
        {c.window && <p className="mt-2 text-smoke">Served {formatTime12h(c.window.start)}–{formatTime12h(c.window.end)}</p>}
      </header>
      <MenuBrowser single categories={[c]} timeZone={menu.location.timezone} orderingEnabled={menu.location.ordering.enabled} />
      <nav aria-label="More of the menu" className="mx-auto max-w-[88rem] border-t border-ash px-5 sm:px-[5%] py-12">
        <ul className="flex flex-wrap gap-2">
          {menu.categories.filter((x) => x.id !== c.id).map((x) => (
            <li key={x.id}><Link href={`/menu/category/${x.slug}`} className="inline-block border border-char px-5 py-2.5 text-sm font-medium hover:bg-char hover:text-cream">{x.name}</Link></li>
          ))}
        </ul>
      </nav>
    </>
  );
}
