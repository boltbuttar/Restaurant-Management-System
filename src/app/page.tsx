import Link from "next/link";

/**
 * Placeholder home page. The real customer website (GSAP, menu, ordering,
 * SEO) is Phase 2. Kept static so it costs nothing to serve.
 */
export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-bone px-6 text-center">
      <p className="text-sm tracking-[0.2em] text-smoke uppercase">Austin, Texas</p>
      <h1 className="mt-4 font-display text-6xl tracking-tight sm:text-8xl">Lumen Kitchen</h1>
      <p className="mt-6 max-w-md text-smoke">Our new website is being cooked up. Online ordering and reservations are coming soon.</p>
      <Link href="/login" className="mt-10 text-sm text-ember underline-offset-4 hover:underline">
        Staff sign in
      </Link>
    </main>
  );
}
