import "server-only";
import { openingHoursSpecification } from "@/domain/hours";
import { centsToDecimalString } from "@/domain/money";
import { publicEnv } from "@/lib/env";
import { menuImageUrl } from "@/lib/images";
import type { PublicItem, PublicMenu } from "./public-menu";

/**
 * schema.org JSON-LD. One NAP source (the locations row) feeds these, the
 * header and the footer, so they always agree with Google Business Profile.
 */
export function siteUrl(path = "") {
  return `${(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "")}${path}`;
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
    servesCuisine: ["American", "Texan"],
    priceRange: "$$",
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
