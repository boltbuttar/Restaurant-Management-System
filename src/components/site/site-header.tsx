import Link from "next/link";
import { BagButton } from "./bag";

export function SiteHeader({ name, canReserve }: { name: string; canReserve: boolean }) {
  return (
    <header className="site-header sticky top-0 z-40 settle bg-bone">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:rounded focus:bg-char focus:px-3 focus:py-2 focus:text-cream">
        Skip to content
      </a>
      <div className="mx-auto flex h-20 max-w-[88rem] items-center justify-between gap-3 px-5 sm:gap-6 sm:px-[5%]">
        <Link href="/" className="font-display text-[1.35rem] tracking-tight whitespace-nowrap sm:text-[1.7rem]">
          {name}
        </Link>
        <nav aria-label="Main" className="flex items-center gap-1 sm:gap-4">
          <Link href="/menu" className="px-2 py-2 sm:px-3 hover:underline underline-offset-8">
            Menu
          </Link>
          {canReserve && (
            <Link href="/reserve" className="px-2 py-2 sm:px-3 hover:underline underline-offset-8">
              Reserve
            </Link>
          )}
          <Link href="/about" className="hidden px-3 py-2 underline-offset-8 hover:underline sm:inline">
            About
          </Link>
          <Link href="/contact" className="hidden px-3 py-2 underline-offset-8 hover:underline sm:inline">
            Contact
          </Link>
          <BagButton />
        </nav>
      </div>
    </header>
  );
}
