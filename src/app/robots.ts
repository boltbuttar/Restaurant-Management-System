import type { MetadataRoute } from "next";
import { siteUrl } from "@/server/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/kitchen", "/board", "/login", "/auth", "/checkout", "/order/", "/reservation/", "/waitlist/", "/t/", "/api/"] },
    // A hidden demo site (see next.config.ts) doesn't offer its pages for indexing.
    ...(process.env.HIDE_FROM_SEARCH === "true" ? {} : { sitemap: siteUrl("/sitemap.xml") }),
  };
}
