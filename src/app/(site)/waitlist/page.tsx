import type { Metadata } from "next";
import Link from "next/link";
import { WaitlistForm } from "@/components/site/waitlist-form";
import { getPublicMenu } from "@/server/public-menu";

export const metadata: Metadata = {
  title: "Join the waitlist",
  description: "No table free? Join the Lumen Kitchen waitlist from your phone and watch your place in line.",
  alternates: { canonical: "/waitlist" },
};

export default async function WaitlistPage() {
  const menu = await getPublicMenu();
  return (
    <div className="mx-auto max-w-3xl px-5 pt-14 pb-24">
      <h1 className="font-display text-6xl tracking-tight sm:text-7xl">Waitlist</h1>
      <p className="mt-4 mb-10 max-w-xl text-lg text-char/80">
        All tables full? Add your name and watch your place in line from your phone. Planning ahead? <Link href="/reserve" className="text-ember underline underline-offset-4">Reserve a table</Link> instead.
      </p>
      {menu?.location.onlineWaitlist
        ? <WaitlistForm hours={menu.hours} closures={menu.closures} timeZone={menu.location.timezone} />
        : <p className="text-lg">Please ask our team at the door to add you.</p>}
    </div>
  );
}
