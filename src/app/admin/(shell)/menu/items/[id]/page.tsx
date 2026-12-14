import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/ui";
import type { ALLERGENS, DIETARY_TAGS, PREP_STATIONS } from "@/domain/menu-tags";
import { centsToDecimalString } from "@/domain/money";
import { requireStaff } from "@/server/auth";
import { getCategories, getItem, getModifierGroups } from "@/server/queries/menu";
import { ItemForm } from "../item-form";

export const metadata: Metadata = { title: "Edit item" };

async function EditItemPage({ params }: PageProps<"/admin/menu/items/[id]">) {
  const staff = await requireStaff("owner", "manager");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const [{ item, modifierGroupIds }, categories, groups] = await Promise.all([
    getItem(staff.locationId, id),
    getCategories(staff.locationId),
    getModifierGroups(staff.locationId),
  ]);

  return (
    <>
      <PageHeader title={item.name} back={{ href: "/admin/menu", label: "Menu items" }} />
      <ItemForm
        key={item.updated_at}
        id={item.id}
        locationId={staff.locationId}
        categories={categories.map((c) => ({ id: c.id, name: c.name }))}
        groups={groups.map((g) => ({ id: g.id, name: g.name, minSelect: g.min_select, maxSelect: g.max_select, optionCount: g.options.length }))}
        initial={{
          categoryId: item.category_id,
          name: item.name,
          slug: item.slug,
          description: item.description ?? "",
          price: centsToDecimalString(item.price_cents),
          imagePath: item.image_path,
          imageAlt: item.image_alt ?? "",
          isAvailable: item.is_available,
          // DB check constraints guarantee these are valid tags
          allergens: item.allergens as (typeof ALLERGENS)[number][],
          dietaryTags: item.dietary_tags as (typeof DIETARY_TAGS)[number][],
          calories: item.calories == null ? "" : String(item.calories),
          isCombo: item.is_combo,
          taxExempt: item.tax_exempt,
          prepStation: item.prep_station as (typeof PREP_STATIONS)[number],
          modifierGroupIds,
        }}
      />
    </>
  );
}

export default streamed(EditItemPage);
