"use client";
import { useRouter } from "next/navigation";
import { Badge, Button } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import { setReservationStatus } from "@/server/actions/reservations";
import type { ReservationSource, ReservationStatus } from "@/types/database";

const BADGE: Record<ReservationStatus, { label: string; tone: "neutral" | "ok" | "warn" | "danger" | "accent" }> = {
  pending: { label: "Needs approval", tone: "warn" },
  confirmed: { label: "Confirmed", tone: "ok" },
  seated: { label: "Seated", tone: "accent" },
  completed: { label: "Finished", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  no_show: { label: "No-show", tone: "danger" },
};
export const ReservationBadge = ({ status }: { status: ReservationStatus }) => <Badge tone={BADGE[status].tone}>{BADGE[status].label}</Badge>;

/** Buttons for what can happen next. `now` (ms) comes from the page, so "Seat" only shows around arrival time. */
export function ReservationActions({ reservation: r, now }: { reservation: { id: string; status: ReservationStatus; guest_name: string; starts_at: string; source?: ReservationSource }; now: number }) {
  const router = useRouter();
  const confirm = useConfirm();
  const { run, pending } = useAction(setReservationStatus);
  const until = Date.parse(r.starts_at) - now;

  async function move(to: ReservationStatus) {
    await run(r.id, to);
    router.refresh(); // also after an error: the row may have changed meanwhile
  }
  const cancel = async (declining: boolean) => {
    const yes = await confirm({
      title: declining ? `Decline the request from ${r.guest_name}?` : `Cancel ${r.guest_name}'s reservation?`,
      body: "The table is released. If we have an email address, the guest is told right away.",
      confirmLabel: declining ? "Decline request" : "Cancel reservation",
      destructive: true,
    });
    if (yes) await move("cancelled");
  };

  return (
    <div className="flex flex-wrap gap-2">
      {r.status === "pending" && (
        <>
          <Button size="sm" variant="primary" disabled={pending} onClick={() => move("confirmed")}>Approve</Button>
          <Button size="sm" variant="danger" disabled={pending} onClick={() => cancel(true)}>Decline</Button>
        </>
      )}
      {r.status === "confirmed" && (
        <>
          {until < 3 * 3_600_000 && <Button size="sm" variant="primary" disabled={pending} onClick={() => move("seated")}>Seat</Button>}
          {until < 0 && <Button size="sm" disabled={pending} onClick={() => move("no_show")}>No-show</Button>}
          <Button size="sm" variant="danger" disabled={pending} onClick={() => cancel(false)}>Cancel</Button>
        </>
      )}
      {r.status === "seated" && (
        <>
          <Button size="sm" variant="primary" disabled={pending} onClick={() => move("completed")}>Guests left</Button>
          <Button size="sm" disabled={pending} onClick={() => move(r.source === "walk_in" ? "cancelled" : "confirmed")}>Undo seating</Button>
        </>
      )}
      {r.status === "no_show" && <Button size="sm" disabled={pending} onClick={() => move("confirmed")}>They arrived</Button>}
    </div>
  );
}
