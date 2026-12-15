import { Suspense } from "react";
import { can, requireStaff } from "@/server/auth";
import { MenuTabs } from "./menu-tabs";

export default function MenuLayout({ children }: LayoutProps<"/admin/menu">) {
  return (
    <>
      <Suspense fallback={null}><EditorTabs /></Suspense>
      {children}
    </>
  );
}

/** Chefs only use the item list, so they get no tabs. */
async function EditorTabs() {
  return can.editMenu(await requireStaff()) ? <MenuTabs /> : null;
}
