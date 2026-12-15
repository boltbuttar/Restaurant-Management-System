import "server-only";
import { createHash } from "node:crypto";
import { after } from "next/server";
import { createPublicClient } from "@/lib/supabase/public";
import { applyPaymentIntent, sendOrderConfirmation } from "./orders";
import { isStripeConfigured, stripe } from "./stripe";

export type TrackedOrder = {
  order_number: number;
  status: "received" | "accepted" | "preparing" | "ready" | "picked_up" | "served" | "cancelled";
  type: string;
  customer_first_name: string;
  pickup_at: string;
  is_asap: boolean;
  payment_method: "card" | "counter";
  payment_status: "unpaid" | "pending" | "paid" | "failed" | "refunded" | "partially_refunded";
  subtotal_cents: number;
  service_charge_cents: number;
  tax_cents: number;
  tip_cents: number;
  total_cents: number;
  created_at: string;
  ready_at: string | null;
  items: { name: string; quantity: number; modifiers: { name: string }[]; notes: string | null; line_total_cents: number }[];
  location: { name: string; phone: string | null; address_line1: string | null; city: string | null; region: string | null; postal_code: string | null; timezone: string };
};

const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

/** The guest's live-update topic; matches app.orders_broadcast() in SQL. */
export const trackingTopic = (token: string) => `order:${createHash("sha256").update(token, "utf8").digest("hex")}`;

export async function getTrackedOrder(token: string): Promise<TrackedOrder | null> {
  if (!TOKEN.test(token)) return null;
  const { data, error } = await createPublicClient().rpc("get_order_tracking", { p_token: token });
  if (error) throw error;
  return (data as TrackedOrder | null) ?? null;
}

/**
 * After Stripe redirects back (or our own redirect after an inline payment),
 * confirm the PaymentIntent with Stripe directly. This makes payments work
 * without a webhook tunnel in development; in production the webhook usually
 * gets there first and this is a no-op. The token must match the intent's
 * metadata, so nobody can mark another order paid.
 */
export async function syncPaymentFromReturn(token: string, paymentIntentId: string | undefined) {
  if (!paymentIntentId || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId) || !isStripeConfigured()) return;
  try {
    const intent = await stripe().paymentIntents.retrieve(paymentIntentId);
    if (intent.metadata.tracking_token !== token) return;
    const paid = await applyPaymentIntent({ id: intent.id, status: intent.status, amount_received: intent.amount_received, metadata: intent.metadata });
    if (paid) after(() => sendOrderConfirmation(paid.orderId, paid.token));
  } catch (e) {
    console.error("[tracking] payment sync failed:", (e as Error).message);
  }
}
