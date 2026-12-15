import type { MetadataRoute } from "next";
import { getPublicPosts } from "@/server/public-content";
import { getPublicMenu, itemIndex } from "@/server/public-menu";
import { siteUrl } from "@/server/seo";

/** Every public page, one URL per category, dish and blog post; refreshed with the cached data. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [menu, posts] = await Promise.all([getPublicMenu(), getPublicPosts()]);
  const items = menu ? [...itemIndex(menu).values()] : [];
  return [
    { url: siteUrl("/"), changeFrequency: "weekly", priority: 1 },
    { url: siteUrl("/menu"), changeFrequency: "daily", priority: 0.9 },
    ...(menu?.location.reservations.enabled ? [{ url: siteUrl("/reserve"), changeFrequency: "monthly" as const, priority: 0.8 }] : []),
    ...(menu?.location.onlineWaitlist ? [{ url: siteUrl("/waitlist"), changeFrequency: "monthly" as const, priority: 0.5 }] : []),
    { url: siteUrl("/order-online"), changeFrequency: "monthly", priority: 0.8 },
    { url: siteUrl("/about"), changeFrequency: "monthly", priority: 0.5 },
    { url: siteUrl("/contact"), changeFrequency: "monthly", priority: 0.7 },
    ...(menu?.categories ?? []).map((c) => ({ url: siteUrl(`/menu/category/${c.slug}`), changeFrequency: "weekly" as const, priority: 0.7 })),
    ...(posts.length ? [{ url: siteUrl("/blog"), changeFrequency: "weekly" as const, priority: 0.5 }] : []),
    ...posts.map((p) => ({ url: siteUrl(`/blog/${p.slug}`), lastModified: p.updated_at, priority: 0.5 })),
    ...items.map((i) => ({ url: siteUrl(`/menu/${i.slug}`), changeFrequency: "weekly" as const, priority: 0.6 })),
  ];
}
