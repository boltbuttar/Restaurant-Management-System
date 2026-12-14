import { MenuTabs } from "./menu-tabs";

export default function MenuLayout({ children }: LayoutProps<"/admin/menu">) {
  return (
    <>
      <MenuTabs />
      {children}
    </>
  );
}
