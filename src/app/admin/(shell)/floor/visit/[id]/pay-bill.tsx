"use client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import { formatCents } from "@/domain/money";
import { takeVisitPayment } from "@/server/actions/reservations";

/** Marks everything unpaid on the bill as paid. The amount is re-checked, in case guests just ordered more. */
export function PayBill({ visitId, dueCents, place }: { visitId: string; dueCents: number; place: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const { run, pending } = useAction(takeVisitPayment);
  return (
    <Button
      size="sm"
      variant="primary"
      disabled={pending}
      onClick={async () => {
        const yes = await confirm({
          title: `Took ${formatCents(dueCents)} from ${place}?`,
          body: "Confirm once you have the cash or the card terminal approved it.",
          confirmLabel: "Yes, paid",
        });
        if (!yes) return;
        await run(visitId, dueCents);
        router.refresh();
      }}
    >
      Take payment
    </Button>
  );
}
