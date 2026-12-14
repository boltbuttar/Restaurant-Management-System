import "server-only";
import { getCategories, getItemList } from "@/server/queries/menu";

/** Items for the schedule editor's picker, in menu order, with category names. */
export async function scheduleItems(locationId: string) {
  const [categories, items] = await Promise.all([getCategories(locationId), getItemList(locationId)]);
  const cat = new Map(categories.map((c, i) => [c.id, { name: c.name, order: i }]));
  return items
    .sort((a, b) => (cat.get(a.category_id)?.order ?? 0) - (cat.get(b.category_id)?.order ?? 0) || a.sort - b.sort)
    .map((i) => ({ id: i.id, name: i.name, priceCents: i.price_cents, category: cat.get(i.category_id)?.name ?? "" }));
}
