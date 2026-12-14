import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/server/auth";
import { getCategories, getItemList } from "@/server/queries/menu";
import { CategoriesManager } from "./categories-manager";

export const metadata: Metadata = { title: "Menu categories" };

async function CategoriesPage() {
  const staff = await requireStaff("owner", "manager");
  const [categories, items] = await Promise.all([getCategories(staff.locationId), getItemList(staff.locationId)]);
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.category_id, (counts.get(i.category_id) ?? 0) + 1);

  return (
    <>
      <PageHeader title="Categories" description="Drag to set the order guests see on the menu." />
      <CategoriesManager
        categories={categories.map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          description: c.description ?? "",
          isActive: c.is_active,
          availableFrom: c.available_from?.slice(0, 5) ?? "",
          availableTo: c.available_to?.slice(0, 5) ?? "",
          itemCount: counts.get(c.id) ?? 0,
        }))}
      />
    </>
  );
}

export default streamed(CategoriesPage);
