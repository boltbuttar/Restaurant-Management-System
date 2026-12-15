"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button, Field, Input } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import { formatCents } from "@/domain/money";
import { canAdvance, canCancel, canRefund, canTakePayment, nextStatus, type OrderFacts } from "@/domain/order-state";
import { advanceOrder, cancelOrder, refundCancelledOrder, takePayment } from "@/server/actions/orders";
import type { StaffRole } from "@/types/database";

const LABEL = { accepted: "Accept", preparing: "Start preparing", ready: "Mark ready", picked_up: "Picked up", served: "Served" };

/** Buttons for what this role can do with this order right now. `compact` = list row (no cancel/refund). */
export function OrderActions({ order: o, role, compact = false }: { order: OrderFacts & { id: string; order_number: number; total_cents: number }; role: StaffRole; compact?: boolean }) {
  const router = useRouter();
  const confirm = useConfirm();
  const advance = useAction(advanceOrder);
  const pay = useAction(takePayment);
  const cancel = useAction(cancelOrder);
  const refund = useAction(refundCancelledOrder);
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const busy = advance.pending || pay.pending || cancel.pending || refund.pending;
  const to = nextStatus(o) as keyof typeof LABEL | null;
  const refunds = o.payment_method === "card" && o.payment_status === "paid";

  return (
    <div className="flex flex-wrap gap-2">
      {canTakePayment(o, role) && (
        <Button disabled={busy} variant={o.status === "ready" ? "primary" : "secondary"}
          onClick={async () => {
            if (await confirm({ title: `Took ${formatCents(o.total_cents)} for order #${o.order_number}?`, body: "Confirm once you have the cash or the card terminal approved it.", confirmLabel: "Yes, paid" })) {
              await pay.run(o.id);
              router.refresh();
            }
          }}>
          Take payment
        </Button>
      )}
      {to && canAdvance(o, role) && (
        <Button variant="primary" disabled={busy} onClick={async () => { await advance.run(o.id, to); router.refresh(); }}>{LABEL[to]}</Button>
      )}
      {!compact && canRefund(o, role) && (
        <Button variant="danger" disabled={busy}
          onClick={async () => {
            if (await confirm({ title: `Refund ${formatCents(o.total_cents)}?`, body: "The full amount goes back to the guest's card.", confirmLabel: "Refund card", destructive: true })) {
              await refund.run(o.id);
              router.refresh();
            }
          }}>
          Refund card
        </Button>
      )}
      {!compact && canCancel(o, role) && (
        <>
          <Button disabled={busy} onClick={() => dialog.current?.showModal()}>Cancel order</Button>
          <dialog ref={dialog} aria-labelledby="cancel-title" className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-line bg-paper p-0 text-char shadow-xl backdrop:bg-char/40">
            <form className="space-y-4 p-6" onSubmit={async (e) => { e.preventDefault(); dialog.current?.close(); await cancel.run(o.id, reason); router.refresh(); }}>
              <h2 id="cancel-title" className="text-lg font-semibold">Cancel order #{o.order_number}?</h2>
              <p className="text-sm text-smoke">
                {refunds ? `${formatCents(o.total_cents)} will be refunded to the guest's card. ` : o.payment_status === "paid" ? `Give ${formatCents(o.total_cents)} back at the counter; it will be recorded as refunded. ` : ""}This can&apos;t be undone.
              </p>
              <Field label="Reason" htmlFor="reason" hint="Only staff see this.">
                <Input id="reason" aria-describedby="reason-hint" required maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <div className="flex justify-end gap-2">
                <Button type="button" onClick={() => dialog.current?.close()}>Keep order</Button>
                <Button type="submit" variant="danger">{refunds ? "Cancel and refund" : "Cancel order"}</Button>
              </div>
            </form>
          </dialog>
        </>
      )}
    </div>
  );
}
