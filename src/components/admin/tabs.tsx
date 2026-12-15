"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui";

/** Section tabs. The longest matching tab wins, so "/admin/menu" and "/admin/menu/categories" can sit side by side. */
export function Tabs({ label, tabs }: { label: string; tabs: { href: string; label: string }[] }) {
  const pathname = usePathname();
  const current = tabs
    .filter((t) => pathname === t.href || pathname.startsWith(`${t.href}/`))
    .reduce<string>((best, t) => (t.href.length > best.length ? t.href : best), "");
  return (
    <nav aria-label={label} className="-mx-1 mb-6 overflow-x-auto">
      <ul className="flex min-w-max gap-1 border-b border-line px-1">
        {tabs.map((t) => (
          <li key={t.href}>
            <Link
              href={t.href}
              aria-current={t.href === current ? "page" : undefined}
              className={cn("-mb-px inline-block border-b-2 px-3 py-2 text-sm font-medium", t.href === current ? "border-ember text-char" : "border-transparent text-smoke hover:text-char")}
            >
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
