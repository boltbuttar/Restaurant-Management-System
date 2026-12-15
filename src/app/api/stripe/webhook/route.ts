/**
 * Stripe webhook: the source of truth for "paid".
 * - Signature verified against the raw body (STRIPE_WEBHOOK_SECRET).
 * - Idempotent: each event id is recorded once; Stripe retries on non-2xx,
 *   and mark_order_paid only changes a pending order, so replays are no-ops.
 */
import { after } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { applyPaymentIntent, sendOrderConfirmation } from "@/server/orders";
import { stripe } from "@/server/stripe";

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = request.headers.get("stripe-signature");
  if (!secret || !signature) return new Response("Webhook not configured", { status: 400 });

  const body = await request.text();
  let event;
  try {
    event = await stripe().webhooks.constructEventAsync(body, signature, secret);
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }

  const db = createServiceClient();
  const { error: dup } = await db.from("stripe_events").insert({ event_id: event.id, type: event.type });
  if (dup?.code === "23505") return Response.json({ received: true, duplicate: true });
  if (dup) return new Response("Storage error", { status: 500 });

  try {
    switch (event.type) {
      case "payment_intent.succeeded":
      case "payment_intent.payment_failed":
      case "payment_intent.canceled": {
        const intent = event.data.object;
        const paid = await applyPaymentIntent({
          id: intent.id,
          status: intent.status,
          amount_received: intent.amount_received,
          metadata: intent.metadata,
        });
        if (paid) after(() => sendOrderConfirmation(paid.orderId, paid.token));
        break;
      }
      case "charge.refunded": {
        // Also covers refunds made in the Stripe dashboard.
        const charge = event.data.object;
        const pi = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
        if (pi) {
          const { error } = await db.rpc("mark_order_refunded", { p_payment_intent: pi, p_refunded_cents: charge.amount_refunded });
          if (error) throw error;
        }
        break;
      }
      default:
        break; // other events are acknowledged and ignored
    }
  } catch (e) {
    // Forget the event so Stripe's retry gets processed.
    await db.from("stripe_events").delete().eq("event_id", event.id);
    console.error("[stripe-webhook]", event.type, (e as Error).message);
    return new Response("Processing error", { status: 500 });
  }
  return Response.json({ received: true });
}
