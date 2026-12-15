import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AddItemButton } from "@/components/site/add-item-button";
import { ItemFacts } from "@/components/site/item-dialog";
import { JsonLd } from "@/components/site/json-ld";
import { MenuImage } from "@/components/site/menu-image";
import { formatCents } from "@/domain/money";
import { describeWindow } from "@/domain/schedule";
import { menuImageUrl } from "@/lib/images";
import { getPublicMenu, itemIndex } from "@/server/public-menu";
import { breadcrumbJsonLd, itemJsonLd, pageMetadata } from "@/server/seo";

async function findItem(slug: string) {
  const menu = await getPublicMenu();
  const item = menu ? [...itemIndex(menu).values()].find((i) => i.slug === slug) : undefined;
  return menu && item ? { menu, item } : null;
}

export async function generateMetadata({ params }: PageProps<"/menu/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const found = await findItem(slug);
  if (!found) return { title: "Not found" };
  const { item } = found;
  return pageMetadata(`/menu/${item.slug}`, () => ({
    title: `${item.name} · ${formatCents(item.priceCents)}`,
    description: item.description ?? `${item.name} from our ${item.categoryName.toLowerCase()} menu. Order online for pickup.`,
  }), item.imagePath ? { image: { url: menuImageUrl(item.imagePath, 1600), alt: item.imageAlt ?? item.name } } : {});
}

/**
 * Item detail page: one indexable URL per dish. Data comes from the cached
 * menu, so the dynamic part (reading params) is cheap.
 */
export default function ItemPage({ params }: PageProps<"/menu/[slug]">) {
  return (
    <Suspense fallback={<div className="mx-auto h-[70vh] max-w-[88rem] animate-pulse px-5 sm:px-[5%] py-12"><div className="h-full rounded-3xl bg-ash/50" /></div>}>
      <Item params={params} />
    </Suspense>
  );
}

async function Item({ params }: { params: PageProps<"/menu/[slug]">["params"] }) {
  const { slug } = await params;
  const found = await findItem(slug);
  if (!found) notFound();
  const { menu, item } = found;
  return (
    <article className="mx-auto grid max-w-[88rem] items-center gap-14 px-5 sm:px-[5%] py-12 md:grid-cols-2 md:py-16">
      <JsonLd data={itemJsonLd(item)} />
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Menu", path: "/menu" }, { name: item.categoryName, path: `/menu/category/${item.categorySlug}` }, { name: item.name, path: `/menu/${item.slug}` }])} />
      <div className="plate aspect-square w-full max-w-[38rem] self-start justify-self-center bg-paper">
        <MenuImage path={item.imagePath} alt={item.imageAlt} name={item.name} sizes="(min-width: 768px) 50vw, 100vw" priority className="size-full" />
      </div>
      <div className="md:pt-6">
        <nav aria-label="Breadcrumb" className="text-sm text-smoke">
          <Link href="/menu" className="hover:text-ember">Menu</Link> <span aria-hidden>/</span>{" "}
          <Link href={`/menu/category/${item.categorySlug}`} className="hover:text-ember">{item.categoryName}</Link>
        </nav>
        <h1 className="mt-4 font-display text-5xl leading-tight tracking-tight sm:text-6xl">{item.name}</h1>
        <p className="tabular mt-4 text-2xl">{formatCents(item.priceCents)}</p>
        {item.specials.map((s) => (
          <p key={s.name} className="mt-1 text-ember">{s.name}: {formatCents(s.priceCents)} · {describeWindow(s.window)}</p>
        ))}
        {item.description && <p className="mt-6 text-lg text-char/80">{item.description}</p>}
        <ItemFacts item={item} />
        {item.modifierGroups.length > 0 && (
          <p className="mt-4 text-sm text-smoke">Options: {item.modifierGroups.map((g) => g.name).join(", ")}</p>
        )}
        <div className="mt-8">
          {menu.location.ordering.enabled ? (
            <AddItemButton item={item} timeZone={menu.location.timezone} />
          ) : (
            <p className="text-smoke">Online ordering is paused. Call us to order.</p>
          )}
        </div>
      </div>
    </article>
  );
}
