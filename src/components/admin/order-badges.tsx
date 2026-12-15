import { Badge } from "@/components/ui";
import { STATUS_LABEL } from "@/domain/order-state";
import type { OrderStatus, PaymentMethod, PaymentStatus } from "@/types/database";

export function StatusBadge({ status }: { status: OrderStatus }) {
  const tone = status === "cancelled" ? "danger" : status === "ready" ? "ok" : status === "received" ? "accent" : status === "picked_up" || status === "served" ? "neutral" : "warn";
  return <Badge tone={tone}>{STATUS_LABEL[status]}</Badge>;
}

const PAY: Record<PaymentStatus, string> = {
  unpaid: "Due at counter",
  pending: "Awaiting card",
  paid: "Paid",
  failed: "Card failed",
  refunded: "Refunded",
  partially_refunded: "Partly refunded",
};
export function PaymentBadge({ method, status, cancelled = false }: { method: PaymentMethod; status: PaymentStatus; cancelled?: boolean }) {
  if (cancelled && status !== "paid" && status !== "refunded" && status !== "partially_refunded") return <Badge>Not charged</Badge>;
  if (cancelled && status === "paid") return <Badge tone="danger">Refund due</Badge>;
  const tone = status === "paid" ? "ok" : status === "failed" ? "danger" : status === "unpaid" || status === "pending" ? "warn" : "neutral";
  return <Badge tone={tone}>{status === "paid" ? (method === "card" ? "Paid by card" : "Paid at counter") : PAY[status]}</Badge>;
}
