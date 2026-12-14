import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/server/auth";
import { getCategories, getModifierGroups } from "@/server/queries/menu";
import { ItemForm } from "../item-form";

export const metadata: Metadata = { title: "Add item" };

async function NewItemPage({ searchParams }: PageProps<"/admin/menu/items/new">) {
  const staff = await requireStaff("owner", "manager");
  const [categories, groups, sp] = await Promise.all([
    getCategories(staff.locationId),
    getModifierGroups(staff.locationId),
    searchParams,
  ]);
  const preset = typeof sp.category === "string" && categories.some((c) => c.id === sp.category) ? sp.category : "";

  return (
    <>
      <PageHeader title="Add item" back={{ href: "/admin/menu", label: "Menu items" }} />
      <ItemForm
        id={null}
        locationId={staff.locationId}
        categories={categories.map((c) => ({ id: c.id, name: c.name }))}
        groups={groups.map((g) => ({ id: g.id, name: g.name, minSelect: g.min_select, maxSelect: g.max_select, optionCount: g.options.length }))}
        initial={{
          categoryId: preset || categories[0]?.id || "",
          name: "",
          slug: "",
          description: "",
          price: "",
          imagePath: null,
          imageAlt: "",
          isAvailable: true,
          allergens: [],
          dietaryTags: [],
          calories: "",
          isCombo: false,
          taxExempt: false,
          prepStation: "kitchen",
          modifierGroupIds: [],
        }}
      />
    </>
  );
}

export default streamed(NewItemPage);
