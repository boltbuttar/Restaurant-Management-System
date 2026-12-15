import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { ButtonLink, PageHeader } from "@/components/ui";
import { MENU_ROLES } from "@/domain/access";
import { can, requireStaff } from "@/server/auth";
import { getCategories, getItemList } from "@/server/queries/menu";
import { ItemsTable } from "./items-table";

export const metadata: Metadata = { title: "Menu" };

async function MenuItemsPage({ searchParams }: PageProps<"/admin/menu">) {
  const staff = await requireStaff(...MENU_ROLES);
  const [categories, items, sp] = await Promise.all([
    getCategories(staff.locationId),
    getItemList(staff.locationId),
    searchParams,
  ]);
  const initialCategoryId =
    typeof sp.category === "string" && categories.some((c) => c.id === sp.category) ? sp.category : "";
  const editable = can.editMenu(staff);

  return (
    <>
      <PageHeader
        title="Menu items"
        description={
          editable
            ? `${items.length} items in ${categories.length} categories. Changes go live on the website immediately.`
            : "Mark items sold out when the kitchen runs out. Managers edit everything else."
        }
        actions={
          editable && (
            <ButtonLink href="/admin/menu/items/new" variant="primary">
              Add item
            </ButtonLink>
          )
        }
      />
      <ItemsTable
        items={items}
        categories={categories.map((c) => ({ id: c.id, name: c.name }))}
        editable={editable}
        initialCategoryId={initialCategoryId}
      />
    </>
  );
}

export default streamed(MenuItemsPage);
