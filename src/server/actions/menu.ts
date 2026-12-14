"use server";
/**
 * Menu Server Actions. Every action:
 *   1. re-checks the caller's role (never trusts the UI),
 *   2. validates input with the shared Zod schema,
 *   3. takes location_id from the staff profile, never from the client,
 *   4. writes through the user's own Supabase client so RLS is the final guard,
 *   5. calls updateTag("menu") so the public site shows the change on the next
 *      request (read-your-own-writes), and the admin page re-renders.
 */
import { updateTag } from "next/cache";
import { parseMenuCsv, type ImportPreview } from "@/domain/menu-csv";
import { MENU_IMAGE_BUCKET, imageVariantPath } from "@/lib/images";
import { createClient } from "@/lib/supabase/server";
import {
  bulkItemsSchema,
  categorySchema,
  itemSchema,
  modifierGroupSchema,
  reorderSchema,
  scheduleSchema,
  type BulkItemsInput,
  type CategoryInput,
  type ItemInput,
  type ModifierGroupInput,
  type ScheduleInput,
} from "@/lib/validation/menu";
import { dbError, fail, FORBIDDEN, ok, zodFieldErrors, type ActionResult } from "@/server/action-result";
import { staffForAction } from "@/server/auth";
import { z } from "zod";

const MENU_TAG = "menu";
const uuid = z.uuid();

const SLUG_TAKEN = "This URL handle is already used. Pick another one.";

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export async function saveCategory(id: string | null, input: CategoryInput): Promise<ActionResult<{ id: string }>> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (id !== null && !uuid.safeParse(id).success) return fail("Invalid category");
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) return fail("Please fix the highlighted fields.", zodFieldErrors(parsed.error));
  const v = parsed.data;

  const supabase = await createClient();
  const row = {
    name: v.name,
    slug: v.slug,
    description: v.description || null,
    is_active: v.isActive,
    available_from: v.availableFrom,
    available_to: v.availableTo,
  };

  if (id) {
    const { error } = await supabase
      .from("menu_categories")
      .update(row)
      .eq("id", id)
      .eq("location_id", staff.locationId)
      .select("id")
      .single();
    if (error) return dbError(error, { unique: SLUG_TAKEN });
    updateTag(MENU_TAG);
    return ok({ id }, "Category saved");
  }

  const { data: last } = await supabase
    .from("menu_categories")
    .select("sort")
    .eq("location_id", staff.locationId)
    .order("sort", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { data, error } = await supabase
    .from("menu_categories")
    .insert({ ...row, location_id: staff.locationId, sort: (last?.sort ?? 0) + 10 })
    .select("id")
    .single();
  if (error) return dbError(error, { unique: SLUG_TAKEN });
  updateTag(MENU_TAG);
  return ok({ id: data.id }, "Category created");
}

export async function deleteCategory(id: string): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (!uuid.safeParse(id).success) return fail("Invalid category");
  const supabase = await createClient();
  const { count } = await supabase
    .from("menu_items")
    .select("id", { count: "exact", head: true })
    .eq("category_id", id);
  if (count) return fail(`Move or delete the ${count} item(s) in this category first.`);
  const { error } = await supabase.from("menu_categories").delete().eq("id", id).eq("location_id", staff.locationId);
  if (error) return dbError(error);
  updateTag(MENU_TAG);
  return ok(undefined, "Category deleted");
}

export async function reorderCategories(ids: string[]): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  const parsed = reorderSchema.safeParse(ids);
  if (!parsed.success) return fail("Invalid order");
  const supabase = await createClient();
  const { error } = await supabase.rpc("reorder_menu_categories", { p_ids: parsed.data });
  if (error) return dbError(error);
  updateTag(MENU_TAG);
  return ok(undefined);
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

export async function saveItem(id: string | null, input: ItemInput): Promise<ActionResult<{ id: string }>> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (id !== null && !uuid.safeParse(id).success) return fail("Invalid item");
  const parsed = itemSchema.safeParse(input);
  if (!parsed.success) return fail("Please fix the highlighted fields.", zodFieldErrors(parsed.error));
  const v = parsed.data;

  // An uploaded image must live in this location's folder.
  if (v.imagePath && !v.imagePath.startsWith(`${staff.locationId}/`)) return fail("Invalid image");

  const supabase = await createClient();
  const row = {
    category_id: v.categoryId,
    name: v.name,
    slug: v.slug,
    description: v.description || null,
    price_cents: v.price,
    image_path: v.imagePath,
    image_alt: v.imageAlt || null,
    is_available: v.isAvailable,
    allergens: v.allergens,
    dietary_tags: v.dietaryTags,
    calories: v.calories,
    is_combo: v.isCombo,
    tax_exempt: v.taxExempt,
    prep_station: v.prepStation,
  };

  let itemId = id;
  let previousImage: string | null = null;
  if (id) {
    const { data: before } = await supabase.from("menu_items").select("image_path").eq("id", id).maybeSingle();
    previousImage = before?.image_path ?? null;
    const { error } = await supabase
      .from("menu_items")
      .update(row)
      .eq("id", id)
      .eq("location_id", staff.locationId)
      .select("id")
      .single();
    if (error) return dbError(error, { unique: SLUG_TAKEN });
  } else {
    const { data: last } = await supabase
      .from("menu_items")
      .select("sort")
      .eq("category_id", v.categoryId)
      .order("sort", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data, error } = await supabase
      .from("menu_items")
      .insert({ ...row, location_id: staff.locationId, sort: (last?.sort ?? 0) + 10 })
      .select("id")
      .single();
    if (error) return dbError(error, { unique: SLUG_TAKEN });
    itemId = data.id;
  }

  const { error: groupsError } = await supabase.rpc("set_item_modifier_groups", {
    p_item_id: itemId!,
    p_group_ids: v.modifierGroupIds,
  });
  if (groupsError) {
    updateTag(MENU_TAG);
    return fail("The item was saved, but its modifier groups could not be updated. Try saving again.");
  }

  if (previousImage && previousImage !== v.imagePath) await removeImage(previousImage);
  updateTag(MENU_TAG);
  return ok({ id: itemId! }, id ? "Item saved" : "Item created");
}

export async function deleteItem(id: string): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (!uuid.safeParse(id).success) return fail("Invalid item");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("menu_items")
    .delete()
    .eq("id", id)
    .eq("location_id", staff.locationId)
    .select("image_path")
    .single();
  if (error) return dbError(error);
  if (data.image_path) await removeImage(data.image_path);
  updateTag(MENU_TAG);
  return ok(undefined, "Item deleted");
}

/** Chefs may 86 items too, through a dedicated RPC (no other edit rights). */
export async function setItemAvailability(id: string, available: boolean): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager", "chef");
  if (!staff) return FORBIDDEN;
  if (!uuid.safeParse(id).success || typeof available !== "boolean") return fail("Invalid request");
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_item_availability", { p_item_id: id, p_available: available });
  if (error) return dbError(error);
  updateTag(MENU_TAG);
  return ok(undefined, available ? "Back on the menu" : "Marked sold out");
}

export async function bulkUpdateItems(input: BulkItemsInput): Promise<ActionResult<{ count: number }>> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  const parsed = bulkItemsSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request");
  const v = parsed.data;
  const supabase = await createClient();
  const scoped = () => supabase.from("menu_items");

  let count = 0;
  switch (v.action) {
    case "set_available": {
      const { data, error } = await scoped()
        .update({ is_available: v.value })
        .in("id", v.ids)
        .eq("location_id", staff.locationId)
        .select("id");
      if (error) return dbError(error);
      count = data.length;
      break;
    }
    case "move": {
      const { data, error } = await scoped()
        .update({ category_id: v.categoryId })
        .in("id", v.ids)
        .eq("location_id", staff.locationId)
        .select("id");
      if (error) return dbError(error);
      count = data.length;
      break;
    }
    case "adjust_price": {
      const { data, error } = await supabase.rpc("bulk_adjust_prices", {
        p_ids: v.ids,
        p_percent: v.percent,
        p_round_cents: v.roundCents,
      });
      if (error) return dbError(error);
      count = data ?? 0;
      break;
    }
    case "delete": {
      const { data, error } = await scoped()
        .delete()
        .in("id", v.ids)
        .eq("location_id", staff.locationId)
        .select("image_path");
      if (error) return dbError(error);
      count = data.length;
      await Promise.all(data.filter((d) => d.image_path).map((d) => removeImage(d.image_path!)));
      break;
    }
  }
  updateTag(MENU_TAG);
  return ok({ count }, `${count} item${count === 1 ? "" : "s"} updated`);
}

export async function reorderItems(ids: string[]): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  const parsed = reorderSchema.safeParse(ids);
  if (!parsed.success) return fail("Invalid order");
  const supabase = await createClient();
  const { error } = await supabase.rpc("reorder_menu_items", { p_ids: parsed.data });
  if (error) return dbError(error);
  updateTag(MENU_TAG);
  return ok(undefined);
}

/** Best effort: a leftover image costs storage, never correctness. */
async function removeImage(imagePath: string) {
  const supabase = await createClient();
  const { error } = await supabase.storage
    .from(MENU_IMAGE_BUCKET)
    .remove([imageVariantPath(imagePath, 640), imageVariantPath(imagePath, 1600)]);
  if (error) console.warn("[menu] could not remove image", imagePath, error.message);
}

// ---------------------------------------------------------------------------
// Modifier groups
// ---------------------------------------------------------------------------

export async function saveModifierGroup(
  id: string | null,
  input: ModifierGroupInput,
): Promise<ActionResult<{ id: string }>> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (id !== null && !uuid.safeParse(id).success) return fail("Invalid group");
  const parsed = modifierGroupSchema.safeParse(input);
  if (!parsed.success) return fail("Please fix the highlighted fields.", zodFieldErrors(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const row = { name: v.name, min_select: v.minSelect, max_select: v.maxSelect };

  let groupId = id;
  if (id) {
    const { error } = await supabase
      .from("modifier_groups")
      .update(row)
      .eq("id", id)
      .eq("location_id", staff.locationId)
      .select("id")
      .single();
    if (error) return dbError(error);
  } else {
    const { data, error } = await supabase
      .from("modifier_groups")
      .insert({ ...row, location_id: staff.locationId })
      .select("id")
      .single();
    if (error) return dbError(error);
    groupId = data.id;
  }

  const { error } = await supabase.rpc("save_modifier_options", {
    p_group_id: groupId!,
    p_options: v.options.map((o) => ({
      ...(o.id ? { id: o.id } : {}),
      name: o.name,
      price_delta_cents: o.price,
      is_available: o.isAvailable,
    })),
  });
  if (error) return dbError(error);
  updateTag(MENU_TAG);
  return ok({ id: groupId! }, id ? "Modifier group saved" : "Modifier group created");
}

export async function deleteModifierGroup(id: string): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (!uuid.safeParse(id).success) return fail("Invalid group");
  const supabase = await createClient();
  const { error } = await supabase.from("modifier_groups").delete().eq("id", id).eq("location_id", staff.locationId);
  if (error) return dbError(error);
  updateTag(MENU_TAG);
  return ok(undefined, "Modifier group deleted");
}

// ---------------------------------------------------------------------------
// Schedules (happy hour etc.)
// ---------------------------------------------------------------------------

export async function saveSchedule(id: string | null, input: ScheduleInput): Promise<ActionResult<{ id: string }>> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (id !== null && !uuid.safeParse(id).success) return fail("Invalid schedule");
  const parsed = scheduleSchema.safeParse(input);
  if (!parsed.success) return fail("Please fix the highlighted fields.", zodFieldErrors(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const row = {
    name: v.name,
    weekdays: [...new Set(v.weekdays)].sort(),
    start_time: v.startTime,
    end_time: v.endTime,
    is_active: v.isActive,
  };

  let scheduleId = id;
  if (id) {
    const { error } = await supabase
      .from("menu_schedules")
      .update(row)
      .eq("id", id)
      .eq("location_id", staff.locationId)
      .select("id")
      .single();
    if (error) return dbError(error);
  } else {
    const { data, error } = await supabase
      .from("menu_schedules")
      .insert({ ...row, location_id: staff.locationId })
      .select("id")
      .single();
    if (error) return dbError(error);
    scheduleId = data.id;
  }

  const { error } = await supabase.rpc("save_schedule_prices", {
    p_schedule_id: scheduleId!,
    p_prices: v.prices.map((p) => ({ item_id: p.itemId, price_cents: p.price })),
  });
  if (error) return dbError(error);
  updateTag(MENU_TAG);
  return ok({ id: scheduleId! }, id ? "Schedule saved" : "Schedule created");
}

export async function deleteSchedule(id: string): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (!uuid.safeParse(id).success) return fail("Invalid schedule");
  const supabase = await createClient();
  const { error } = await supabase.from("menu_schedules").delete().eq("id", id).eq("location_id", staff.locationId);
  if (error) return dbError(error);
  updateTag(MENU_TAG);
  return ok(undefined, "Schedule deleted");
}

// ---------------------------------------------------------------------------
// CSV import (export is a Route Handler: /admin/menu/export)
// ---------------------------------------------------------------------------

/**
 * `apply: false` = dry run: validate and report what would change.
 * `apply: true`  = re-validate on the server and import in one transaction.
 */
export async function importMenuCsv(
  csvText: string,
  apply: boolean,
): Promise<ActionResult<Omit<ImportPreview, "rows"> & { applied: boolean }>> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (typeof csvText !== "string") return fail("Invalid file");

  const supabase = await createClient();
  const [{ data: items, error: e1 }, { data: cats, error: e2 }] = await Promise.all([
    supabase.from("menu_items").select("slug").eq("location_id", staff.locationId),
    supabase.from("menu_categories").select("name").eq("location_id", staff.locationId),
  ]);
  if (e1 || e2) return dbError((e1 ?? e2)!);

  const preview = parseMenuCsv(csvText, {
    itemSlugs: items.map((i) => i.slug),
    categoryNames: cats.map((c) => c.name),
  });
  const { rows, ...summary } = preview;
  if (!apply || preview.errors.length || rows.length === 0) return ok({ ...summary, applied: false });

  const { error } = await supabase.rpc("import_menu_items", { p_location_id: staff.locationId, p_rows: rows });
  if (error) return dbError(error, { unique: "Two categories would get the same URL handle. Rename one." });
  updateTag(MENU_TAG);
  return ok({ ...summary, applied: true }, `Imported ${rows.length} item${rows.length === 1 ? "" : "s"}`);
}
