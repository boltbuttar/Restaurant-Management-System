"use client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import { rotateTableQr } from "@/server/actions/reservations";

export const PrintButton = () => <Button variant="primary" onClick={() => window.print()}>Print</Button>;

/** For a code that was photographed and misused: the printed one stops working at once. */
export function RotateQr({ tableId, label }: { tableId: string; label: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const { run, pending } = useAction(rotateTableQr);
  return (
    <Button
      size="sm"
      variant="ghost"
      className="mt-2 print:hidden"
      disabled={pending}
      onClick={async () => {
        const yes = await confirm({
          title: `Replace the code for table ${label}?`,
          body: "The printed code stops working right away, also for guests sitting there now. You'll need to print the new one.",
          confirmLabel: "Replace code",
          destructive: true,
        });
        if (!yes) return;
        await run(tableId);
        router.refresh();
      }}
    >
      Replace code<span className="sr-only"> for table {label}</span>
    </Button>
  );
}
