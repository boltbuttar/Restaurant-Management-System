import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LiveRefresh } from "@/components/ops/live-refresh";
import { LeaveWaitlist } from "@/components/site/leave-waitlist";
import { guests } from "@/domain/availability";
import { waitText } from "@/domain/waitlist";
import { getWaitEntry, waitTopic } from "@/server/dine-in";

export const metadata: Metadata = { title: "Your place in line", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function PlacePage(props: PageProps<"/waitlist/[token]">) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-2xl px-5 py-24"><div className="h-64 animate-pulse rounded-3xl bg-ash/50" /></div>}>
      <Place {...props} />
    </Suspense>
  );
}

async function Place({ params }: PageProps<"/waitlist/[token]">) {
  const { token } = await params;
  const w = await getWaitEntry(token);
  if (!w) notFound();
  const waited = Math.floor((new Date().getTime() - Date.parse(w.created_at)) / 60_000);
  const left = w.quoted_minutes === null ? null : Math.max(5, Math.ceil((w.quoted_minutes - waited) / 5) * 5);

  return (
    <div className="mx-auto max-w-2xl px-5 py-14">
      {(w.status === "waiting" || w.status === "notified") && <LiveRefresh topic={waitTopic(token)} />}
      <div role="status" aria-live="polite">
        {w.status === "waiting" && (
          <>
            <h1 className="font-display text-5xl tracking-tight sm:text-6xl">{w.ahead === 0 ? "You're next." : `${w.ahead} ${w.ahead === 1 ? "party" : "parties"} ahead of you.`}</h1>
            <p className="mt-4 text-lg text-char/80">
              Hi {w.first_name}, you&apos;re on the list for {guests(w.party_size)}.{" "}
              {left !== null && w.quoted_minutes! > 0 && <>{waitText(left)} to go, as a guess. </>}Keep this page open: it updates by itself.
            </p>
          </>
        )}
        {w.status === "notified" && (
          <>
            <h1 className="font-display text-5xl tracking-tight text-ok sm:text-6xl">Your table is ready.</h1>
            <p className="mt-4 text-lg">{w.first_name}, please come to the host stand. We&apos;ll hold it for a few minutes.</p>
          </>
        )}
        {w.status === "seated" && <h1 className="font-display text-5xl tracking-tight sm:text-6xl">Enjoy your meal, {w.first_name}.</h1>}
        {w.status === "left" && <h1 className="font-display text-5xl tracking-tight sm:text-6xl">You&apos;re off the waitlist.</h1>}
      </div>
      {(w.status === "waiting" || w.status === "notified") && <LeaveWaitlist token={token} />}
      {w.status === "left" && <Link href="/waitlist" className="mt-8 inline-flex h-12 items-center rounded-full bg-ember px-6 font-medium text-white hover:bg-ember-dark">Join again</Link>}
      {w.status === "waiting" && <p className="mt-10"><Link href="/menu" className="text-ember underline-offset-4 hover:underline">Look at the menu while you wait</Link></p>}
    </div>
  );
}
