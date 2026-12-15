import "server-only";
import type { Metadata } from "next";
import { openingHoursSpecification } from "@/domain/hours";
import { centsToDecimalString } from "@/domain/money";
import { publicEnv } from "@/lib/env";
import { menuImageUrl } from "@/lib/images";
import type { PublicPost } from "./public-content";
import { getPublicMenu, type PublicItem, type PublicMenu } from "./public-menu";

/**
 * schema.org JSON-LD. One NAP source (the locations row) feeds these, the
 * header and the footer, so they always agree with Google Business Profile.
 */
export function siteUrl(path = "") {
  return `${(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "")}${path}`;
}

/**
 * Title, description, canonical URL and the cards that Facebook, iMessage, X
 * and others show for a link. `image` is a full URL; without one the generated
 * brand card is used. The text can depend on the restaurant's details.
 */
export async function pageMetadata(
  path: string,
  text: (r: { name: string; city: string; cuisine: string; menu: PublicMenu | null }) => { title: string; description: string; absolute?: boolean },
  o: { image?: { url: string; alt: string }; article?: { publishedTime: string; modifiedTime: string } } = {},
): Promise<Metadata> {
  const menu = await getPublicMenu();
  const name = menu?.location.name ?? "Restaurant";
  const { title, description, absolute } = text({ name, city: menu?.location.city ?? "town", cuisine: menu?.location.website.cuisines[0] ?? "", menu });
  const images = [o.image ?? { url: "/opengraph-image", width: 1200, height: 630, alt: name }];
  const full = absolute ? title : `${title} | ${name}`;
  return {
    title: { absolute: full },
    description,
    alternates: { canonical: path },
    openGraph: { title: full, description, url: path, siteName: name, locale: "en_US", images, ...(o.article ? { type: "article", ...o.article } : { type: "website" }) },
    twitter: { card: "summary_large_image", title: full, description, images },
  };
}

export function restaurantJsonLd(menu: PublicMenu) {
  const l = menu.location;
  return {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    "@id": siteUrl("/#restaurant"),
    name: l.name,
    url: siteUrl("/"),
    telephone: l.phone ?? undefined,
    email: l.email ?? undefined,
    image: siteUrl("/opengraph-image"),
    servesCuisine: l.website.cuisines.length ? l.website.cuisines : undefined,
    priceRange: l.website.priceRange,
    sameAs: [l.website.googleUrl, l.website.instagramUrl, l.website.facebookUrl].filter(Boolean),
    acceptsReservations: l.reservations.enabled ? siteUrl("/reserve") : false,
    hasMenu: siteUrl("/menu"),
    address: {
      "@type": "PostalAddress",
      streetAddress: [l.addressLine1, l.addressLine2].filter(Boolean).join(", "),
      addressLocality: l.city ?? undefined,
      addressRegion: l.region ?? undefined,
      postalCode: l.postalCode ?? undefined,
      addressCountry: "US",
    },
    geo: l.latitude !== null && l.longitude !== null ? { "@type": "GeoCoordinates", latitude: l.latitude, longitude: l.longitude } : undefined,
    openingHoursSpecification: openingHoursSpecification(menu.hours),
    potentialAction: [
      { "@type": "OrderAction", target: siteUrl("/menu"), deliveryMethod: "http://purl.org/goodrelations/v1#DeliveryModePickUp" },
      ...(l.reservations.enabled
        ? [{ "@type": "ReserveAction", target: siteUrl("/reserve"), result: { "@type": "FoodEstablishmentReservation", name: "Table reservation" } }]
        : []),
    ],
  };
}

function menuItemLd(i: PublicItem) {
  const hasImage = Boolean(i.imagePath && publicEnv().NEXT_PUBLIC_SUPABASE_URL);
  return {
    "@type": "MenuItem",
    name: i.name,
    url: siteUrl(`/menu/${i.slug}`),
    description: i.description ?? undefined,
    image: hasImage ? menuImageUrl(i.imagePath!, 1600) : undefined,
    suitableForDiet: i.dietaryTags.flatMap((t) => DIET[t] ?? []),
    nutrition: i.calories !== null ? { "@type": "NutritionInformation", calories: `${i.calories} calories` } : undefined,
    offers: {
      "@type": "Offer",
      price: centsToDecimalString(i.priceCents),
      priceCurrency: "USD",
      availability: i.isAvailable ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    },
  };
}

const DIET: Record<string, string> = {
  vegetarian: "https://schema.org/VegetarianDiet",
  vegan: "https://schema.org/VeganDiet",
  gluten_free: "https://schema.org/GlutenFreeDiet",
  halal: "https://schema.org/HalalDiet",
  kosher: "https://schema.org/KosherDiet",
};

export function menuJsonLd(menu: PublicMenu) {
  return {
    "@context": "https://schema.org",
    "@type": "Menu",
    "@id": siteUrl("/menu#menu"),
    name: `${menu.location.name} menu`,
    url: siteUrl("/menu"),
    inLanguage: "en-US",
    hasMenuSection: menu.categories.map((c) => ({
      "@type": "MenuSection",
      name: c.name,
      description: c.description ?? undefined,
      hasMenuItem: c.items.map(menuItemLd),
    })),
  };
}

export function itemJsonLd(item: PublicItem) {
  return { "@context": "https://schema.org", ...menuItemLd(item) };
}

export function breadcrumbJsonLd(trail: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.name, item: siteUrl(t.path) })),
  };
}

export function postJsonLd(post: PublicPost, restaurant: string) {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.excerpt,
    image: post.cover_path ? menuImageUrl(post.cover_path, 1600) : siteUrl("/opengraph-image"),
    datePublished: post.published_at,
    dateModified: post.updated_at > post.published_at ? post.updated_at : post.published_at,
    author: post.author ? { "@type": "Person", name: post.author } : { "@type": "Organization", name: restaurant, url: siteUrl("/") },
    publisher: { "@id": siteUrl("/#restaurant"), "@type": "Restaurant", name: restaurant },
    mainEntityOfPage: siteUrl(`/blog/${post.slug}`),
  };
}
