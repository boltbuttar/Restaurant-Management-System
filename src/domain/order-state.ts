/**
 * Order state machine, mirrored from public.transition_order() so screens
 * only offer buttons that will work. The database has the final say.
 */
import type { OrderStatus, OrderType, PaymentMethod, PaymentStatus, StaffRole } from "@/types/database";

export type OrderFacts = { status: OrderStatus; type: OrderType; payment_method: PaymentMethod; payment_status: PaymentStatus; is_held?: boolean };

const KITCHEN: StaffRole[] = ["owner", "manager", "chef"];
const FRONT: StaffRole[] = ["owner", "manager", "waiter", "cashier"];
const MANAGERS: StaffRole[] = ["owner", "manager"];

export const ACTIVE_STATUSES: OrderStatus[] = ["received", "accepted", "preparing", "ready"];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  received: "New",
  accepted: "Accepted",
  preparing: "Preparing",
  ready: "Ready",
  picked_up: "Picked up",
  served: "Served",
  cancelled: "Cancelled",
};

/** The next step forward, or null when the order is finished. */
export function nextStatus(o: Pick<OrderFacts, "status" | "type">): OrderStatus | null {
  switch (o.status) {
    case "received": return "accepted";
    case "accepted": return "preparing";
    case "preparing": return "ready";
    case "ready": return o.type === "dine_in" ? "served" : "picked_up";
    default: return null;
  }
}

export function canAdvance(o: OrderFacts, role: StaffRole): boolean {
  if (o.is_held || (o.payment_method === "card" && o.payment_status !== "paid")) return false;
  switch (nextStatus(o)) {
    case "accepted": return true;
    case "preparing":
    case "ready": return KITCHEN.includes(role);
    case "picked_up": return FRONT.includes(role) && o.payment_status === "paid";
    case "served": return FRONT.includes(role);
    default: return false;
  }
}

export const canRecall = (o: OrderFacts, role: StaffRole) => o.status === "ready" && KITCHEN.includes(role);

export function canCancel(o: OrderFacts, role: StaffRole): boolean {
  if (!ACTIVE_STATUSES.includes(o.status)) return false;
  if (MANAGERS.includes(role)) return true;
  return FRONT.includes(role) && (o.status === "received" || o.status === "accepted") && o.payment_status !== "paid";
}

export const canTakePayment = (o: OrderFacts, role: StaffRole) =>
  !o.is_held && o.payment_method === "counter" && o.payment_status === "unpaid" && o.status !== "cancelled" && FRONT.includes(role);

/** A cancelled order whose card payment still has to go back. */
export const canRefund = (o: OrderFacts, role: StaffRole) =>
  o.status === "cancelled" && o.payment_method === "card" && o.payment_status === "paid" && MANAGERS.includes(role);

// ------------------------------------------------------------ ticket timing
export type Timing = { elapsedSeconds: number; level: "ok" | "soon" | "late"; scheduledLater: boolean };

/**
 * How long the kitchen has had a ticket. A scheduled order's clock starts
 * `leadMinutes` before pickup (until then it waits under "Scheduled").
 * Amber at two thirds of the late threshold, red at the threshold.
 */
export function ticketTiming(
  o: { created_at: string; pickup_at: string; is_asap: boolean; is_held?: boolean },
  now: Date,
  opts: { leadMinutes: number; lateMinutes: number },
): Timing {
  const created = Date.parse(o.created_at);
  const start = o.is_asap ? created : Math.max(created, Date.parse(o.pickup_at) - opts.leadMinutes * 60_000);
  const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - start) / 1000));
  const late = opts.lateMinutes * 60;
  return {
    elapsedSeconds,
    level: elapsedSeconds >= late ? "late" : elapsedSeconds >= (late * 2) / 3 ? "soon" : "ok",
    scheduledLater: Boolean(o.is_held) || now.getTime() < start,
  };
}

/** 754 -> "12:34", 3700 -> "1:01:40" */
export function formatElapsed(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const ss = String(seconds % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
