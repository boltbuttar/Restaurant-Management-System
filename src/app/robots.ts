import type { MetadataRoute } from "next";
import { siteUrl } from "@/server/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/kitchen", "/board", "/login", "/auth", "/checkout", "/order/", "/reservation/", "/api/"] },
    sitemap: siteUrl("/sitemap.xml"),
  };
}
