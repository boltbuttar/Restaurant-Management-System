import { Suspense } from "react";
import { Tabs } from "@/components/admin/tabs";
import { requireStaff } from "@/server/auth";

export default function SettingsLayout({ children }: LayoutProps<"/admin/settings">) {
  return (
    <>
      <Suspense fallback={<div className="mb-6 h-10 border-b border-line" />}><SettingsTabs /></Suspense>
      {children}
    </>
  );
}

async function SettingsTabs() {
  const staff = await requireStaff("owner", "manager");
  const own = [{ href: "/admin/settings", label: "General" }];
  const rules = [{ href: "/admin/settings/orders", label: "Orders & tax" }, { href: "/admin/settings/reservations", label: "Reservations" }];
  const owner = staff.role === "owner";
  return (
    <Tabs
      label="Settings sections"
      tabs={[...(owner ? own : []), { href: "/admin/settings/hours", label: "Hours & holidays" }, ...(owner ? rules : []), { href: "/admin/settings/emails", label: "Emails" }]}
    />
  );
}
