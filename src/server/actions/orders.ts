"use server";
/**
 * Staff order actions. Each runs as the signed-in user, so the database
 * functions check role, state and payment; Stripe refunds then use the
 * server's keys.
 */
import { after } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { fail, FORBIDDEN, ok, type ActionResult } from "../action-result";
import { staffForAction } from "../auth";
import { refundOrder, sendReadyEmail } from "../orders";

const id = z.uuid();
const target = z.enum(["accepted", "preparing", "ready", "picked_up", "served"]);

const DETAIL: Record<string, string> = {
  illegal_transition: "This order has already moved on. The screen will refresh.",
  unpaid_card: "The card payment hasn't gone through yet.",
  unpaid_counter: "Take payment before handing over this order.",
  reason_required: "Enter a reason for cancelling.",
  not_payable: "This order can't be paid at the counter.",
};

function orderError(e: { code?: string; details?: string | null; message?: string }): ActionResult<never> {
  if (e.code === "42501") return FORBIDDEN;
  const known = DETAIL[e.details ?? ""];
  if (known) return fail(known);
  console.error("[orders]", e.code, e.message);
  return fail("Couldn't update the order. Please try again.");
}

export async function advanceOrder(orderId: string, to: z.infer<typeof target>): Promise<ActionResult> {
  if (!(await staffForAction())) return FORBIDDEN;
  if (!id.safeParse(orderId).success || !target.safeParse(to).success) return fail("Unknown order.");
  const { error } = await (await createClient()).rpc("transition_order", { p_order: orderId, p_to: to });
  if (error) return orderError(error);
  if (to === "ready") after(() => sendReadyEmail(orderId));
  return ok(undefined);
}

export async function setItemStatus(itemId: string, status: "queued" | "ready"): Promise<ActionResult> {
  if (!(await staffForAction("owner", "manager", "chef"))) return FORBIDDEN;
  if (!id.safeParse(itemId).success || !["queued", "ready"].includes(status)) return fail("Unknown item.");
  const { error } = await (await createClient()).rpc("set_order_item_status", { p_item: itemId, p_status: status });
  return error ? orderError(error) : ok(undefined);
}

export async function takePayment(orderId: string): Promise<ActionResult> {
  if (!(await staffForAction("owner", "manager", "cashier", "waiter"))) return FORBIDDEN;
  if (!id.safeParse(orderId).success) return fail("Unknown order.");
  const { error } = await (await createClient()).rpc("take_counter_payment", { p_order: orderId });
  return error ? orderError(error) : ok(undefined, "Marked as paid");
}

export async function cancelOrder(orderId: string, reason: string): Promise<ActionResult> {
  if (!(await staffForAction("owner", "manager", "cashier", "waiter"))) return FORBIDDEN;
  if (!id.safeParse(orderId).success) return fail("Unknown order.");
  const db = await createClient();
  const { error } = await db.rpc("transition_order", { p_order: orderId, p_to: "cancelled", p_reason: String(reason).slice(0, 200) });
  if (error) return orderError(error);

  const { data } = await db.from("orders").select("payment_method, payment_status").eq("id", orderId).single();
  if (data?.payment_method !== "card" || data.payment_status !== "paid") return ok(undefined, "Order cancelled");
  try {
    await refundOrder(orderId);
    return ok(undefined, "Order cancelled and refunded");
  } catch (e) {
    console.error("[refund]", (e as Error).message);
    return fail("The order is cancelled, but the refund failed. Use “Refund card” to try again.");
  }
}

/** Retry for a cancelled order whose refund didn't go through. */
export async function refundCancelledOrder(orderId: string): Promise<ActionResult> {
  if (!(await staffForAction("owner", "manager"))) return FORBIDDEN;
  if (!id.safeParse(orderId).success) return fail("Unknown order.");
  // Read through RLS first: proves the order belongs to this manager's location.
  const { data } = await (await createClient()).from("orders").select("status").eq("id", orderId).maybeSingle();
  if (data?.status !== "cancelled") return fail("Only cancelled orders can be refunded here.");
  try {
    await refundOrder(orderId);
    return ok(undefined, "Refunded");
  } catch (e) {
    console.error("[refund]", (e as Error).message);
    return fail("Stripe couldn't refund this payment. Check it in the Stripe dashboard.");
  }
}
