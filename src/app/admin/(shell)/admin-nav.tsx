"use client";
import { Armchair, CalendarDays, ChartColumn, ChefHat, ClipboardList, Contact, Globe, LayoutDashboard, LogOut, Menu as MenuIcon, MonitorCheck, Settings, UtensilsCrossed, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/components/ui";
import { MANAGER_ROLES, MENU_ROLES } from "@/domain/access";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { getBrowserClient } from "@/lib/supabase/browser";
import type { StaffRole } from "@/types/rows";

type NavItem = { href: string; label: string; icon: typeof LayoutDashboard; roles?: readonly StaffRole[]; exact?: boolean };

const NAV: NavItem[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/orders", label: "Orders", icon: ClipboardList },
  { href: "/admin/reservations", label: "Reservations", icon: CalendarDays, roles: FRONT_ROLES },
  { href: "/admin/floor", label: "Floor", icon: Armchair, roles: FRONT_ROLES },
  { href: "/kitchen", label: "Kitchen screen", icon: ChefHat },
  { href: "/board", label: "Pickup board", icon: MonitorCheck },
  { href: "/admin/menu", label: "Menu", icon: UtensilsCrossed, roles: MENU_ROLES },
  { href: "/admin/customers", label: "Customers", icon: Contact, roles: FRONT_ROLES },
  { href: "/admin/reports", label: "Reports", icon: ChartColumn, roles: MANAGER_ROLES },
  { href: "/admin/website", label: "Website", icon: Globe, roles: MANAGER_ROLES },
  { href: "/admin/staff", label: "Staff", icon: Users, roles: MANAGER_ROLES },
  { href: "/admin/settings", label: "Settings", icon: Settings, roles: MANAGER_ROLES },
];

const ROLE_LABEL: Record<StaffRole, string> = {
  owner: "Owner",
  manager: "Manager",
  chef: "Chef",
  waiter: "Waiter",
  cashier: "Cashier",
};

export function AdminNav({ role, name, restaurant }: { role: StaffRole; name: string; restaurant: string }) {
  const pathname = usePathname();
  const router = useRouter();
  // The mobile menu is open only on the page where it was opened, so it
  // closes by itself on navigation (derived state, no effect needed).
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;

  const items = NAV.filter((i) => !i.roles || i.roles.includes(role));
  const isActive = (i: NavItem) => (i.exact ? pathname === i.href : pathname.startsWith(i.href));

  async function signOut() {
    await getBrowserClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <>
      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-paper px-4 py-3 md:hidden print:hidden">
        <span className="font-display text-xl">{restaurant}</span>
        <button
          type="button"
          onClick={() => setOpenOn(open ? null : pathname)}
          aria-expanded={open}
          aria-controls="admin-sidebar"
          className="rounded-lg p-2 hover:bg-mist"
        >
          {open ? <X className="size-5" /> : <MenuIcon className="size-5" />}
          <span className="sr-only">{open ? "Close navigation" : "Open navigation"}</span>
        </button>
      </header>

      <aside
        id="admin-sidebar"
        className={cn(
          "w-full shrink-0 border-line bg-paper print:hidden md:sticky md:top-0 md:not-print:flex md:h-screen md:w-60 md:flex-col md:border-r",
          open ? "block border-b" : "hidden md:not-print:flex",
        )}
      >
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:m-2 focus:rounded focus:bg-paper focus:p-2">
          Skip to content
        </a>
        <div className="hidden px-5 py-5 md:block">
          <span className="font-display text-xl">{restaurant}</span>
        </div>
        <nav aria-label="Admin" className="flex-1 overflow-y-auto px-3 py-2">
          <ul className="space-y-1">
            {items.map((item) => {
              const active = isActive(item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active ? "bg-char text-paper" : "text-char/80 hover:bg-mist hover:text-char",
                    )}
                  >
                    <item.icon className="size-4" aria-hidden />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="border-t border-line px-5 py-4">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="text-xs text-smoke">{ROLE_LABEL[role]}</p>
          <button
            type="button"
            onClick={signOut}
            className="mt-3 inline-flex items-center gap-2 text-sm text-smoke hover:text-char"
          >
            <LogOut className="size-4" aria-hidden /> Sign out
          </button>
        </div>
      </aside>
    </>
  );
}
