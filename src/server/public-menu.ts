import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { CartMenuItem } from "@/domain/cart";
import { readReservationRules, type ReservationRules } from "@/domain/availability";
import type { HoursRow } from "@/domain/hours";
import type { DailyWindow } from "@/domain/schedule";
import { readWebsite, type Website } from "@/domain/website";
import { isSupabaseConfigured, publicEnv } from "@/lib/env";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * Everything the public site needs, in one serializable object: restaurant
 * details (the single NAP source for header, footer and JSON-LD), hours,
 * closures and the active menu with modifiers and time-based prices.
 */
export type PublicItem = CartMenuItem & {
  slug: string;
  description: string | null;
  imagePath: string | null;
  imageAlt: string | null;
  allergens: string[];
  dietaryTags: string[];
  calories: number | null;
  isCombo: boolean;
  categorySlug: string;
  categoryName: string;
  specials: { name: string; priceCents: number; window: DailyWindow }[];
};

export type PublicCategory = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  window: DailyWindow | null;
  items: PublicItem[];
};

export type PublicLocation = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  taxRateBps: number;
  serviceChargeBps: number;
  ordering: { enabled: boolean; leadMinutes: number; intervalMinutes: number; horizonHours: number };
  reservations: ReservationRules;
  /** Guests may order from the QR code on their table. */
  tableOrdering: boolean;
  /** Guests may join the waitlist from their own phone. */
  onlineWaitlist: boolean;
  website: Website;
};

export type PublicMenu = {
  location: PublicLocation;
  hours: HoursRow[];
  closures: string[];
  categories: PublicCategory[];
};

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

export function readOrdering(settings: unknown): PublicLocation["ordering"] {
  const s = (settings && typeof settings === "object" ? settings : {}) as Record<string, unknown>;
  const num = (v: unknown, d: number, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d;
  return {
    enabled: s.onlineOrdering !== false,
    leadMinutes: num(s.pickupLeadMinutes, 20, 5, 180),
    intervalMinutes: [5, 10, 15, 20, 30].includes(s.slotIntervalMinutes as number) ? (s.slotIntervalMinutes as number) : 15,
    horizonHours: num(s.pickupHorizonHours, 24, 1, 72),
  };
}

export function readDineIn(settings: unknown) {
  const s = (settings && typeof settings === "object" ? settings : {}) as Record<string, unknown>;
  return { tableOrdering: s.tableOrdering !== false, onlineWaitlist: s.onlineWaitlist !== false };
}

/**
 * Uncached load. Checkout calls this directly so prices and availability are
 * always current when money is involved.
 */
export async function loadMenu(): Promise<PublicMenu | null> {
  const supabase = createPublicClient();
  const locationId = publicEnv().NEXT_PUBLIC_LOCATION_ID;

  const [loc, hours, closures, categories, items, links, groups, options, schedules, prices] = await Promise.all([
    supabase.from("locations").select("*").eq("id", locationId).maybeSingle(),
    supabase.from("opening_hours").select("weekday, opens_at, closes_at").eq("location_id", locationId),
    supabase.from("closures").select("closed_on").eq("location_id", locationId)
      .gte("closed_on", new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10)),
    supabase.from("menu_categories").select("*").eq("location_id", locationId).eq("is_active", true).order("sort"),
    supabase.from("menu_items").select("*").eq("location_id", locationId).order("sort"),
    supabase.from("menu_item_modifier_groups").select("*").order("sort"),
    supabase.from("modifier_groups").select("*").eq("location_id", locationId),
    supabase.from("modifier_options").select("*").order("sort"),
    supabase.from("menu_schedules").select("*").eq("location_id", locationId).eq("is_active", true),
    supabase.from("schedule_prices").select("*"),
  ]);
  for (const r of [loc, hours, closures, categories, items, links, groups, options, schedules, prices]) {
    if (r.error) throw r.error;
  }
  const l = loc.data;
  if (!l) return null;

  const optionsByGroup = new Map<string, CartMenuItem["modifierGroups"][number]["options"]>();
  for (const o of options.data!) {
    const list = optionsByGroup.get(o.group_id) ?? [];
    list.push({ id: o.id, name: o.name, priceDeltaCents: o.price_delta_cents, isAvailable: o.is_available });
    optionsByGroup.set(o.group_id, list);
  }
  const groupById = new Map(groups.data!.map((g) => [g.id, {
    id: g.id, name: g.name, minSelect: g.min_select, maxSelect: g.max_select, options: optionsByGroup.get(g.id) ?? [],
  }]));
  const scheduleById = new Map(schedules.data!.map((s) => [s.id, s]));

  const categoryById = new Map(categories.data!.map((c) => [c.id, c]));
  const byCategory = new Map<string, PublicItem[]>();
  for (const i of items.data!) {
    const c = categoryById.get(i.category_id);
    if (!c) continue; // hidden category
    const window = c.available_from && c.available_to
      ? { weekdays: ALL_DAYS, start: c.available_from, end: c.available_to } : null;
    const itemPrices = prices.data!.filter((p) => p.item_id === i.id && scheduleById.has(p.schedule_id));
    const item: PublicItem = {
      id: i.id,
      slug: i.slug,
      name: i.name,
      description: i.description,
      priceCents: i.price_cents,
      isAvailable: i.is_available,
      imagePath: i.image_path,
      imageAlt: i.image_alt,
      allergens: i.allergens,
      dietaryTags: i.dietary_tags,
      calories: i.calories,
      isCombo: i.is_combo,
      taxExempt: i.tax_exempt,
      prepStation: i.prep_station,
      categoryActive: true,
      categoryWindow: window,
      categorySlug: c.slug,
      categoryName: c.name,
      modifierGroups: links.data!
        .filter((link) => link.item_id === i.id)
        .map((link) => groupById.get(link.group_id))
        .filter((g) => g !== undefined),
      schedulePrices: itemPrices.map((p) => {
        const s = scheduleById.get(p.schedule_id)!;
        return { scheduleId: s.id, isActive: s.is_active, weekdays: s.weekdays, start: s.start_time, end: s.end_time, priceCents: p.price_cents };
      }),
      specials: itemPrices
        .filter((p) => p.price_cents < i.price_cents)
        .map((p) => {
          const s = scheduleById.get(p.schedule_id)!;
          return { name: s.name, priceCents: p.price_cents, window: { weekdays: s.weekdays, start: s.start_time, end: s.end_time } };
        }),
    };
    const list = byCategory.get(c.id) ?? [];
    list.push(item);
    byCategory.set(c.id, list);
  }

  return {
    location: {
      id: l.id,
      name: l.name,
      phone: l.phone,
      email: l.email,
      addressLine1: l.address_line1,
      addressLine2: l.address_line2,
      city: l.city,
      region: l.region,
      postalCode: l.postal_code,
      latitude: l.latitude === null ? null : Number(l.latitude),
      longitude: l.longitude === null ? null : Number(l.longitude),
      timezone: l.timezone,
      taxRateBps: Number(l.tax_rate_bps),
      serviceChargeBps: l.service_charge_bps,
      ordering: readOrdering(l.settings),
      reservations: readReservationRules(l.settings),
      ...readDineIn(l.settings),
      website: readWebsite(l.settings),
    },
    hours: hours.data!.map((h) => ({ weekday: h.weekday, opensAt: h.opens_at, closesAt: h.closes_at })),
    closures: closures.data!.map((c) => c.closed_on),
    categories: categories.data!
      .map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        description: c.description,
        window: c.available_from && c.available_to ? { weekdays: ALL_DAYS, start: c.available_from, end: c.available_to } : null,
        items: byCategory.get(c.id) ?? [],
      }))
      .filter((c) => c.items.length > 0),
  };
}

/**
 * Cached for the public pages. Every admin menu edit calls updateTag("menu"),
 * so guests see changes on their next request; the hourly lifetime is only a
 * safety net (e.g. for edits made directly in the database).
 */
export async function getPublicMenu(): Promise<PublicMenu | null> {
  "use cache";
  cacheTag("menu");
  cacheLife("hours");
  if (!isSupabaseConfigured()) return null;
  return loadMenu();
}

/** Flat item index for pricing. */
export function itemIndex(menu: PublicMenu): Map<string, PublicItem> {
  return new Map(menu.categories.flatMap((c) => c.items).map((i) => [i.id, i]));
}
