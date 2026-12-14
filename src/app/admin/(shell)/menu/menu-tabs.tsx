"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui";

const TABS = [
  { href: "/admin/menu", label: "Items", match: (p: string) => p === "/admin/menu" || p.startsWith("/admin/menu/items") },
  { href: "/admin/menu/categories", label: "Categories" },
  { href: "/admin/menu/modifiers", label: "Modifiers" },
  { href: "/admin/menu/schedules", label: "Time-based pricing" },
  { href: "/admin/menu/import", label: "Import / Export" },
];

export function MenuTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Menu sections" className="-mx-1 mb-6 overflow-x-auto">
      <ul className="flex min-w-max gap-1 border-b border-line px-1">
        {TABS.map((t) => {
          const active = t.match ? t.match(pathname) : pathname.startsWith(t.href);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "-mb-px inline-block border-b-2 px-3 py-2 text-sm font-medium",
                  active ? "border-ember text-char" : "border-transparent text-smoke hover:text-char",
                )}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
