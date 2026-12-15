"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { leaveWaitlist } from "@/server/actions/waitlist";

export function LeaveWaitlist({ token }: { token: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (!asking) return <button type="button" onClick={() => setAsking(true)} className="mt-8 text-danger underline-offset-4 hover:underline">Leave the waitlist</button>;
  return (
    <div className="mt-8">
      <p>Give up your place in line?</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" disabled={pending} className="h-12 rounded-full bg-danger px-6 font-medium text-white disabled:opacity-60"
          onClick={() => startTransition(async () => {
            const r = await leaveWaitlist(token).catch(() => null);
            if (r?.ok) return router.refresh();
            setError(r?.error ?? "Check your connection and try again.");
          })}>
          Yes, leave
        </button>
        <button type="button" autoFocus onClick={() => setAsking(false)} className="h-12 rounded-full border border-char px-6 font-medium">Keep my place</button>
      </div>
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
    </div>
  );
}
