"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { formatCents } from "@/domain/money";
import { describeWindow, formatTime12h } from "@/domain/schedule";
import type { PublicCategory, PublicItem } from "@/server/public-menu";
import { ItemDialog } from "./item-dialog";
import { MenuImage } from "./menu-image";

/**
 * The full menu. Server-rendered HTML (good for SEO); interactivity is
 * the sticky category bar with scroll-spy and the add-to-bag sheet.
 */
export function MenuBrowser({ categories, timeZone, orderingEnabled, inPlace = false, single = false }: {
  categories: PublicCategory[];
  timeZone: string;
  orderingEnabled: boolean;
  /** At a table, items open here instead of linking to their own page on the public site. */
  inPlace?: boolean;
  /** One category on its own page, which has the heading already. */
  single?: boolean;
}) {
  const [active, setActive] = useState(categories[0]?.slug ?? "");
  const [openItem, setOpenItem] = useState<PublicItem | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const nav = useRef<HTMLDivElement>(null);

  // Scroll-spy: highlight the category whose heading is near the top.
  useEffect(() => {
    const sections = categories.map((c) => document.getElementById(c.slug)).filter((s) => s !== null);
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-120px 0px -60% 0px" },
    );
    sections.forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, [categories]);

  // Keep the active tab visible in the horizontally scrolling bar.
  useEffect(() => {
    nav.current?.querySelector(`[data-slug="${active}"]`)?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [active]);

  useEffect(() => {
    if (openItem) dialog.current?.showModal();
  }, [openItem]);

  return (
    <>
      {!single && <div className="sticky top-16 z-30 border-b border-char/10 bg-bone/95 backdrop-blur">
        <div ref={nav} className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-5 py-3 [scrollbar-width:none]">
          {categories.map((c) => (
            <a
              key={c.id}
              href={`#${c.slug}`}
              data-slug={c.slug}
              aria-current={active === c.slug ? "true" : undefined}
              className="shrink-0 rounded-full px-4 py-2 text-sm font-medium whitespace-nowrap transition-colors hover:bg-ash/60 aria-[current=true]:bg-char aria-[current=true]:text-bone"
            >
              {c.name}
            </a>
          ))}
        </div>
      </div>}

      <div className="mx-auto max-w-6xl px-5 pb-24">
        {categories.map((c) => (
          <section key={c.id} id={c.slug} aria-labelledby={`${c.slug}-h`} className={single ? "pt-4" : "scroll-mt-32 pt-14"}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id={`${c.slug}-h`} className={single ? "sr-only" : "font-display text-4xl tracking-tight sm:text-5xl"}>{c.name}</h2>
              {c.window && (
                <p className="text-sm text-smoke">Served {formatTime12h(c.window.start)}–{formatTime12h(c.window.end)}</p>
              )}
            </div>
            {c.description && !single && <p className="mt-2 max-w-2xl text-smoke">{c.description}</p>}
            <ul className="mt-8 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {c.items.map((item) => (
                <li key={item.id} data-reveal>
                  <ItemCard item={item} orderingEnabled={orderingEnabled} inPlace={inPlace} onAdd={() => setOpenItem(item)} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {openItem && (
        <ItemDialog key={openItem.id} item={openItem} timeZone={timeZone} dialogRef={dialog} onClose={() => setOpenItem(null)} addLabel={inPlace ? "Add" : undefined} />
      )}
    </>
  );
}

function ItemCard({ item, orderingEnabled, inPlace, onAdd }: { item: PublicItem; orderingEnabled: boolean; inPlace: boolean; onAdd: () => void }) {
  const special = item.specials[0];
  return (
    <article className="group relative flex h-full flex-col">
      <div className="relative overflow-hidden rounded-2xl">
        <MenuImage
          path={item.imagePath}
          alt={item.imageAlt}
          name={item.name}
          sizes="(min-width: 1024px) 360px, (min-width: 640px) 50vw, 100vw"
          className="aspect-[4/3] w-full transition-transform duration-500 group-hover:scale-[1.04]"
        />
        {!item.isAvailable && (
          <span className="absolute top-3 left-3 rounded-full bg-char px-3 py-1 text-xs font-medium text-bone">Sold out</span>
        )}
      </div>
      <div className="mt-4 flex items-start justify-between gap-4">
        <h3 className="text-lg leading-snug font-medium">
          {/* The link is the item's canonical page; the whole card is clickable through it. */}
          {inPlace ? item.name : (
            <Link href={`/menu/${item.slug}`} className="after:absolute after:inset-0 focus-visible:outline-none">
              {item.name}
            </Link>
          )}
        </h3>
        <p className="tabular shrink-0">{formatCents(item.priceCents)}</p>
      </div>
      {item.description && <p className="mt-1 line-clamp-2 text-smoke">{item.description}</p>}
      {special && (
        <p className="mt-2 text-sm text-ember">
          {special.name}: {formatCents(special.priceCents)} · {describeWindow(special.window)}
        </p>
      )}
      {item.dietaryTags.length > 0 && (
        <p className="mt-2 text-xs tracking-wide text-smoke uppercase">{item.dietaryTags.map((t) => t.replace(/_/g, " ")).join(" · ")}</p>
      )}
      {orderingEnabled && item.isAvailable && (
        <button
          type="button"
          onClick={onAdd}
          className="relative z-10 mt-4 inline-flex h-11 w-fit items-center gap-2 rounded-full border border-char px-5 text-sm font-medium transition-colors hover:border-ember hover:bg-ember hover:text-white"
          aria-label={`Add ${item.name} to ${inPlace ? "order" : "bag"}`}
        >
          <Plus className="size-4" aria-hidden /> Add
        </button>
      )}
    </article>
  );
}
