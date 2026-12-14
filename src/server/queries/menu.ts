import "server-only";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { MenuCategory, MenuItem, MenuSchedule, ModifierGroup, ModifierOption } from "@/types/rows";

/**
 * Admin menu reads, through the user's client (RLS applies).
 * Separate flat queries joined in TS keep the types simple and every query
 * indexed; the whole menu is a few hundred rows at most.
 */
function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(`Menu query failed: ${res.error.message}`);
  return res.data as T;
}

export async function getCategories(locationId: string): Promise<MenuCategory[]> {
  const supabase = await createClient();
  return check(await supabase.from("menu_categories").select("*").eq("location_id", locationId).order("sort"));
}

export type ItemListRow = Pick<
  MenuItem,
  "id" | "name" | "slug" | "price_cents" | "is_available" | "category_id" | "image_path" | "sort" | "is_combo" | "dietary_tags"
>;

export async function getItemList(locationId: string): Promise<ItemListRow[]> {
  const supabase = await createClient();
  return check(
    await supabase
      .from("menu_items")
      .select("id, name, slug, price_cents, is_available, category_id, image_path, sort, is_combo, dietary_tags")
      .eq("location_id", locationId)
      .order("sort"),
  );
}

export async function getItem(locationId: string, id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("menu_items")
    .select("*")
    .eq("location_id", locationId)
    .eq("id", id)
    .maybeSingle();
  if (error || !data) notFound();
  const groups = check(
    await supabase.from("menu_item_modifier_groups").select("group_id, sort").eq("item_id", id).order("sort"),
  );
  return { item: data, modifierGroupIds: groups.map((g) => g.group_id) };
}

export type GroupWithOptions = ModifierGroup & { options: ModifierOption[]; usedBy: number };

export async function getModifierGroups(locationId: string): Promise<GroupWithOptions[]> {
  const supabase = await createClient();
  const groups = check(
    await supabase.from("modifier_groups").select("*").eq("location_id", locationId).order("name"),
  );
  if (groups.length === 0) return [];
  const ids = groups.map((g) => g.id);
  const [options, links] = await Promise.all([
    supabase.from("modifier_options").select("*").in("group_id", ids).order("sort").then(check),
    supabase.from("menu_item_modifier_groups").select("group_id").in("group_id", ids).then(check),
  ]);
  return groups.map((g) => ({
    ...g,
    options: options.filter((o) => o.group_id === g.id),
    usedBy: links.filter((l) => l.group_id === g.id).length,
  }));
}

export async function getModifierGroup(locationId: string, id: string): Promise<GroupWithOptions> {
  const all = await getModifierGroups(locationId);
  const group = all.find((g) => g.id === id);
  if (!group) notFound();
  return group;
}

export type ScheduleWithPrices = MenuSchedule & { prices: { item_id: string; price_cents: number }[] };

export async function getSchedules(locationId: string): Promise<ScheduleWithPrices[]> {
  const supabase = await createClient();
  const schedules = check(
    await supabase.from("menu_schedules").select("*").eq("location_id", locationId).order("name"),
  );
  if (schedules.length === 0) return [];
  const prices = check(
    await supabase
      .from("schedule_prices")
      .select("schedule_id, item_id, price_cents")
      .in(
        "schedule_id",
        schedules.map((s) => s.id),
      ),
  );
  return schedules.map((s) => ({
    ...s,
    prices: prices.filter((p) => p.schedule_id === s.id).map(({ item_id, price_cents }) => ({ item_id, price_cents })),
  }));
}

export async function getSchedule(locationId: string, id: string): Promise<ScheduleWithPrices> {
  const schedule = (await getSchedules(locationId)).find((s) => s.id === id);
  if (!schedule) notFound();
  return schedule;
}
