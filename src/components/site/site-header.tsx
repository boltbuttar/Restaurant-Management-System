import Link from "next/link";
import { BagButton } from "./bag";

export function SiteHeader({ name, canReserve }: { name: string; canReserve: boolean }) {
  return (
    <header className="sticky top-0 z-40 border-b border-char/10 bg-bone/90 backdrop-blur supports-[backdrop-filter]:bg-bone/75">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:rounded focus:bg-char focus:px-3 focus:py-2 focus:text-bone">
        Skip to content
      </a>
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-5">
        <Link href="/" className="font-display text-2xl tracking-tight">
          {name}
        </Link>
        <nav aria-label="Main" className="flex items-center gap-1 sm:gap-4">
          <Link href="/menu" className="rounded-full px-3 py-2 text-sm font-medium hover:text-ember">
            Menu
          </Link>
          {canReserve && (
            <Link href="/reserve" className="rounded-full px-3 py-2 text-sm font-medium hover:text-ember">
              Reserve
            </Link>
          )}
          <Link href="/#visit" className="hidden rounded-full px-3 py-2 text-sm font-medium hover:text-ember sm:inline">
            Visit
          </Link>
          <BagButton />
        </nav>
      </div>
    </header>
  );
}
