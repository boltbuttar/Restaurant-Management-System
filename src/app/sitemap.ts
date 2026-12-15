import type { MetadataRoute } from "next";
import { getPublicMenu, itemIndex } from "@/server/public-menu";
import { siteUrl } from "@/server/seo";

/** Home, menu, reservations and one URL per dish; refreshed with the menu cache tag. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const menu = await getPublicMenu();
  const items = menu ? [...itemIndex(menu).values()] : [];
  return [
    { url: siteUrl("/"), changeFrequency: "weekly", priority: 1 },
    { url: siteUrl("/menu"), changeFrequency: "daily", priority: 0.9 },
    ...(menu?.location.reservations.enabled ? [{ url: siteUrl("/reserve"), changeFrequency: "monthly" as const, priority: 0.8 }] : []),
    ...(menu?.location.onlineWaitlist ? [{ url: siteUrl("/waitlist"), changeFrequency: "monthly" as const, priority: 0.5 }] : []),
    ...items.map((i) => ({ url: siteUrl(`/menu/${i.slug}`), changeFrequency: "weekly" as const, priority: 0.6 })),
  ];
}
