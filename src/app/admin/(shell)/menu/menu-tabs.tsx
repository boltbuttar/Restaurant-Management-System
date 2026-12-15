import { Tabs } from "@/components/admin/tabs";

export function MenuTabs() {
  return (
    <Tabs
      label="Menu sections"
      tabs={[
        { href: "/admin/menu", label: "Items" },
        { href: "/admin/menu/categories", label: "Categories" },
        { href: "/admin/menu/modifiers", label: "Modifiers" },
        { href: "/admin/menu/schedules", label: "Time-based pricing" },
        { href: "/admin/menu/import", label: "Import / Export" },
      ]}
    />
  );
}
