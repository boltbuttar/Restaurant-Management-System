import Link from "next/link";
import { JsonLd } from "@/components/site/json-ld";
import { MenuImage } from "@/components/site/menu-image";
import { getPublicPosts } from "@/server/public-content";
import { getPublicMenu } from "@/server/public-menu";
import { breadcrumbJsonLd, pageMetadata } from "@/server/seo";

export const generateMetadata = () =>
  pageMetadata("/blog", (r) => ({ title: "Blog", description: `News, recipes and stories from the kitchen at ${r.name} in ${r.city}.` }));

export default async function BlogPage() {
  const [posts, menu] = await Promise.all([getPublicPosts(), getPublicMenu()]);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: menu?.location.timezone ?? "America/New_York", dateStyle: "long" });
  return (
    <div className="mx-auto max-w-4xl px-5 pt-14 pb-24">
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Blog", path: "/blog" }])} />
      <h1 className="font-display text-6xl tracking-tight sm:text-7xl">From the kitchen</h1>
      {posts.length === 0 && <p className="mt-8 text-lg text-smoke">Nothing here yet. Check back soon.</p>}
      <ul className="mt-12 divide-y divide-ash border-y border-ash">
        {posts.map((p) => (
          <li key={p.id}>
            <Link href={`/blog/${p.slug}`} className="group grid items-center gap-6 py-8 sm:grid-cols-[1fr_auto]">
              <div>
                <p className="text-sm text-smoke"><time dateTime={p.published_at}>{day.format(new Date(p.published_at))}</time></p>
                <h2 className="mt-2 font-display text-3xl tracking-tight group-hover:text-ember sm:text-4xl">{p.title}</h2>
                <p className="mt-3 max-w-xl text-char/80">{p.excerpt}</p>
              </div>
              {p.cover_path && <MenuImage path={p.cover_path} alt="" name={p.title} sizes="(min-width: 640px) 200px, 100vw" className="aspect-[4/3] w-full rounded-2xl sm:w-50" />}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
