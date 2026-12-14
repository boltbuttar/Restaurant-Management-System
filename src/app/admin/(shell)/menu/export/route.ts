/**
 * GET /admin/menu/export -> menu.csv (owner/manager only).
 * Cells that a spreadsheet would run as formulas are neutralized
 * (see domain/menu-csv.ts).
 */
import { exportMenuCsv } from "@/domain/menu-csv";
import { getStaff } from "@/server/auth";
import { getCategories, getItemList } from "@/server/queries/menu";
import { createClient } from "@/lib/supabase/server";

export async function GET() {
  const staff = await getStaff();
  if (!staff || !["owner", "manager"].includes(staff.role) || staff.aal !== "aal2") {
    return new Response("Forbidden", { status: 403 });
  }

  const supabase = await createClient();
  const [categories, list, full] = await Promise.all([
    getCategories(staff.locationId),
    getItemList(staff.locationId),
    supabase
      .from("menu_items")
      .select("id, description, allergens, dietary_tags, calories, tax_exempt, prep_station")
      .eq("location_id", staff.locationId),
  ]);
  if (full.error) return new Response("Export failed", { status: 500 });

  const catName = new Map(categories.map((c, i) => [c.id, { name: c.name, order: i }]));
  const detail = new Map(full.data.map((d) => [d.id, d]));
  const rows = list
    .sort((a, b) => (catName.get(a.category_id)?.order ?? 0) - (catName.get(b.category_id)?.order ?? 0) || a.sort - b.sort)
    .map((i) => {
      const d = detail.get(i.id)!;
      return {
        category: catName.get(i.category_id)?.name ?? "",
        name: i.name,
        slug: i.slug,
        description: d.description,
        priceCents: i.price_cents,
        isAvailable: i.is_available,
        allergens: d.allergens,
        dietaryTags: d.dietary_tags,
        calories: d.calories,
        taxExempt: d.tax_exempt,
        prepStation: d.prep_station,
        sort: i.sort,
      };
    });

  const date = new Date().toISOString().slice(0, 10);
  // BOM so Excel opens UTF-8 (accents, "–") correctly.
  return new Response(`﻿${exportMenuCsv(rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="menu-${date}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
