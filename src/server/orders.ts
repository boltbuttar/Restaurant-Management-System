import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { priceCart, type PricedLine, type PriceCartResult, type TipChoice, type Totals } from "@/domain/cart";
import { asapAvailable, formatSlot, isValidPickupTime } from "@/domain/hours";
import { formatCents } from "@/domain/money";
import { publicEnv } from "@/lib/env";
import { createServiceClient } from "@/lib/supabase/service";
import type { CartLineInput } from "@/domain/cart";
import { escapeHtml, sendEmail } from "./email";
import { itemIndex, loadMenu, type PublicMenu } from "./public-menu";
import { stripe } from "./stripe";

/** Tracking token: 128 random bits, URL-safe. Only its SHA-256 is stored. */
export function newTrackingToken() {
  const token = randomBytes(16).toString("base64url");
  return { token, hashHex: `\\x${createHash("sha256").update(token, "utf8").digest("hex")}` };
}

export type Quote =
  | { ok: true; menu: PublicMenu; pickupAt: Date; isAsap: boolean; priced: Extract<PriceCartResult, { ok: true }> }
  | { ok: false; error: string; priced?: PriceCartResult };

/**
 * The authoritative price check. Loads fresh (uncached) menu rows, checks the
 * pickup time against opening hours and closures, then prices the cart.
 */
export async function quote(
  lines: CartLineInput[],
  tip: TipChoice,
  pickupAtIso: string | null,
  now = new Date(),
): Promise<Quote> {
  const menu = await loadMenu();
  if (!menu) return { ok: false, error: "Online ordering isn't set up yet." };
  const { location, hours } = menu;
  if (!location.ordering.enabled) return { ok: false, error: "Online ordering is paused right now. Please call us." };

  const closures = new Set(menu.closures);
  const o = { hours, closures, now, timeZone: location.timezone, ...location.ordering };
  let pickupAt: Date;
  if (pickupAtIso === null) {
    if (!asapAvailable(o)) return { ok: false, error: "We can't take ASAP orders right now. Please pick a later time." };
    pickupAt = new Date(Math.ceil((now.getTime() + o.leadMinutes * 60_000) / 60_000) * 60_000);
  } else {
    pickupAt = new Date(pickupAtIso);
    if (!isValidPickupTime(o, pickupAt)) return { ok: false, error: "That pickup time is no longer available. Please choose another." };
  }

  const priced = priceCart({
    lines,
    items: itemIndex(menu),
    now,
    pickupAt,
    timeZone: location.timezone,
    taxRateBps: location.taxRateBps,
    serviceChargeBps: location.serviceChargeBps,
    tip,
  });
  if (!priced.ok) return { ok: false, error: priced.errors[0].message, priced };
  return { ok: true, menu, pickupAt, isAsap: pickupAtIso === null, priced };
}

export type NewOrder = {
  quote: Extract<Quote, { ok: true }>;
  customer: { name: string; email: string; phone: string | null; marketingOptIn: boolean };
  notes?: string;
  paymentMethod: "card" | "counter";
};

/** Priced lines in the shape place_order() and place_table_order() take. */
export const orderItems = (lines: PricedLine[]) =>
  lines.map((l) => ({
    menu_item_id: l.itemId,
    name: l.name,
    unit_price_cents: l.unitPriceCents,
    quantity: l.quantity,
    modifiers: l.modifiers,
    notes: l.notes,
    prep_station: l.prepStation,
    tax_exempt: l.taxExempt,
  }));

export const orderTotals = (t: Totals) => ({
  subtotal_cents: t.subtotalCents,
  service_charge_cents: t.serviceChargeCents,
  tax_cents: t.taxCents,
  tip_cents: t.tipCents,
  total_cents: t.totalCents,
});

export async function createOrder(input: NewOrder) {
  const { quote: q } = input;
  const { token, hashHex } = newTrackingToken();
  const { data, error } = await createServiceClient().rpc("place_order", {
    p_location: q.menu.location.id,
    p_order: {
      type: "pickup",
      customer_name: input.customer.name,
      customer_email: input.customer.email,
      customer_phone: input.customer.phone,
      marketing_opt_in: input.customer.marketingOptIn,
      pickup_at: q.pickupAt.toISOString(),
      is_asap: q.isAsap,
      notes: input.notes ?? null,
      ...orderTotals(q.priced.totals),
      payment_method: input.paymentMethod,
    },
    p_items: orderItems(q.priced.lines),
    p_token_hash: hashHex,
  });
  if (error || !data?.[0]) throw error ?? new Error("place_order returned nothing");
  return { orderId: data[0].order_id, orderNumber: data[0].order_number, token };
}

/**
 * Create the PaymentIntent for a card order. The idempotency key makes a
 * retried request return the same intent instead of charging twice.
 */
export async function createPaymentIntent(order: { orderId: string; orderNumber: number; totalCents: number; email: string | null; locationName: string; token: string }) {
  const intent = await stripe().paymentIntents.create(
    {
      amount: order.totalCents,
      currency: "usd",
      automatic_payment_methods: { enabled: true },
      receipt_email: order.email ?? undefined,
      description: `${order.locationName} order #${order.orderNumber}`,
      // tracking_token lets the webhook email a tracking link (only a hash is in our DB).
      metadata: { order_id: order.orderId, order_number: String(order.orderNumber), tracking_token: order.token },
    },
    { idempotencyKey: `order-${order.orderId}` },
  );
  const { error } = await createServiceClient()
    .from("orders")
    .update({ stripe_payment_intent_id: intent.id })
    .eq("id", order.orderId);
  if (error) throw error;
  return intent.client_secret!;
}

/** A card order we couldn't start a payment for is cancelled, never left dangling. */
export async function cancelUnpayableOrder(orderId: string) {
  await createServiceClient()
    .from("orders")
    .update({ status: "cancelled", payment_status: "failed", cancelled_at: new Date().toISOString(), cancel_reason: "Payment could not be started" })
    .eq("id", orderId);
}

/**
 * Apply a PaymentIntent's state to its order (used by the webhook and by the
 * return page, so local development works without a webhook tunnel).
 * Returns the order id when this call moved it to paid.
 */
export async function applyPaymentIntent(intent: { id: string; status: string; amount_received: number; metadata: Record<string, string> }) {
  const db = createServiceClient();
  if (intent.status === "succeeded") {
    const { data, error } = await db.rpc("mark_order_paid", { p_payment_intent: intent.id, p_amount_cents: intent.amount_received });
    if (error) throw error;
    if (data && intent.metadata.order_id) return { orderId: intent.metadata.order_id, token: intent.metadata.tracking_token };
    if (!data) await refundIfCancelled(intent.id);
    return null;
  }
  if (intent.status === "canceled" || intent.status === "requires_payment_method") {
    const { error } = await db.rpc("mark_order_payment_failed", { p_payment_intent: intent.id });
    if (error) throw error;
  }
  return null;
}

/** Confirmation email: order number, items, totals, pickup time, tracking link. */
export async function sendOrderConfirmation(orderId: string, token?: string) {
  const db = createServiceClient();
  const { data: o, error } = await db.from("orders").select("*").eq("id", orderId).single();
  if (error || !o) return console.error("[email] order not found", orderId, error?.message);
  if (!o.customer_email) return; // ordered at the table
  const [{ data: itemRows }, { data: loc }] = await Promise.all([
    db.from("order_items").select("name, quantity, modifiers, notes, line_total_cents").eq("order_id", orderId).order("sort"),
    db.from("locations").select("name, phone, address_line1, city, region, postal_code, timezone").eq("id", o.location_id).single(),
  ]);
  if (!itemRows || !loc) return console.error("[email] order details missing", orderId);
  const items = itemRows.map((i) => ({ ...i, modifiers: (i.modifiers ?? []) as { name: string }[] }));
  const when = o.is_asap ? `ASAP (about ${formatSlot(new Date(o.pickup_at), new Date(o.created_at), loc.timezone)})` : formatSlot(new Date(o.pickup_at), new Date(o.created_at), loc.timezone);
  const address = [loc.address_line1, [loc.city, loc.region].filter(Boolean).join(", "), loc.postal_code].filter(Boolean).join(" ");
  const trackUrl = token ? `${publicEnv().NEXT_PUBLIC_SITE_URL}/order/track/${token}` : null;
  const paid = o.payment_status === "paid";

  const rows = items.map((i) => {
    const mods = i.modifiers.map((m) => m.name).join(", ");
    return `<tr><td style="padding:6px 0">${i.quantity}× ${escapeHtml(i.name)}${mods ? `<br><span style="color:#6b625a;font-size:13px">${escapeHtml(mods)}</span>` : ""}${i.notes ? `<br><span style="color:#6b625a;font-size:13px">“${escapeHtml(i.notes)}”</span>` : ""}</td><td style="padding:6px 0;text-align:right;vertical-align:top">${formatCents(i.line_total_cents)}</td></tr>`;
  });
  const money = (label: string, cents: number, bold = false) =>
    cents || bold ? `<tr><td style="padding:2px 0${bold ? ";font-weight:600" : ""}">${label}</td><td style="text-align:right${bold ? ";font-weight:600" : ""}">${formatCents(cents)}</td></tr>` : "";

  const html = `<!doctype html><html><body style="margin:0;background:#F5F1EA;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1A1714">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
<p style="font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#B8431E;margin:0">${escapeHtml(loc.name)}</p>
<h1 style="font-family:Georgia,serif;font-weight:400;font-size:30px;margin:8px 0 4px">Order #${o.order_number} is in.</h1>
<p style="margin:0 0 20px">Thanks, ${escapeHtml(o.customer_name.split(" ")[0])}. Pickup: <strong>${escapeHtml(when)}</strong>.</p>
${trackUrl ? `<p><a href="${trackUrl}" style="display:inline-block;background:#B8431E;color:#fff;text-decoration:none;padding:12px 20px;border-radius:999px">Track your order</a></p>` : ""}
<table style="width:100%;border-collapse:collapse;margin-top:20px;border-top:1px solid #e3ddd3">${rows.join("")}</table>
<table style="width:100%;border-collapse:collapse;margin-top:12px;border-top:1px solid #e3ddd3;padding-top:8px">
${money("Subtotal", o.subtotal_cents)}${money("Service charge", o.service_charge_cents)}${money("Tax", o.tax_cents)}${money("Tip", o.tip_cents)}${money(paid ? "Paid" : "Pay at the counter", o.total_cents, true)}
</table>
<p style="margin-top:24px;font-size:14px;color:#6b625a">${escapeHtml(address)}${loc.phone ? ` · ${escapeHtml(loc.phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3"))}` : ""}</p>
</div></body></html>`;

  const text = [
    `${loc.name}: order #${o.order_number}`,
    `Pickup: ${when}`,
    "",
    ...items.map((i) => `${i.quantity}x ${i.name}  ${formatCents(i.line_total_cents)}`),
    "",
    `Total: ${formatCents(o.total_cents)} (${paid ? "paid" : "pay at the counter"})`,
    trackUrl ? `Track: ${trackUrl}` : "",
    address,
  ].join("\n");

  await sendEmail({ to: o.customer_email, subject: `${loc.name}: order #${o.order_number} confirmed`, html, text });
}

/** Money that arrived for an order cancelled in the meantime goes straight back. */
async function refundIfCancelled(paymentIntentId: string) {
  const { data } = await createServiceClient()
    .from("orders")
    .select("id, status, payment_status")
    .eq("stripe_payment_intent_id", paymentIntentId)
    .maybeSingle();
  if (data?.status === "cancelled" && data.payment_status === "paid") await refundOrder(data.id);
}

/**
 * Full refund of a card order. The idempotency key makes a double click or
 * a retry return the same refund. Throws if Stripe refuses.
 */
export async function refundOrder(orderId: string) {
  const db = createServiceClient();
  const { data: o, error } = await db.from("orders").select("stripe_payment_intent_id, total_cents, payment_status").eq("id", orderId).single();
  if (error) throw error;
  if (!o.stripe_payment_intent_id || o.payment_status !== "paid") return;
  const refund = await stripe().refunds.create(
    { payment_intent: o.stripe_payment_intent_id, reason: "requested_by_customer" },
    { idempotencyKey: `refund-${orderId}` },
  );
  if (refund.status === "failed" || refund.status === "canceled") throw new Error(`refund ${refund.status}`);
  const { error: e2 } = await db.rpc("mark_order_refunded", { p_payment_intent: o.stripe_payment_intent_id, p_refunded_cents: refund.amount });
  if (e2) throw e2;
}

/** "Your order is ready" email, at most once per order (even after a recall). */
export async function sendReadyEmail(orderId: string) {
  const db = createServiceClient();
  const { data } = await db
    .from("orders")
    .update({ ready_notified_at: new Date().toISOString() })
    .eq("id", orderId)
    .eq("status", "ready")
    .is("ready_notified_at", null)
    .not("customer_email", "is", null) // dine-in food is brought to the table
    .select("order_number, customer_name, customer_email, location_id, payment_status, total_cents");
  const o = data?.[0];
  if (!o?.customer_email) return;
  const { data: loc } = await db.from("locations").select("name, address_line1, city, region, postal_code").eq("id", o.location_id).single();
  if (!loc) return;
  const first = o.customer_name.split(" ")[0];
  const address = [loc.address_line1, [loc.city, loc.region].filter(Boolean).join(", "), loc.postal_code].filter(Boolean).join(" ");
  const pay = o.payment_status === "paid" ? "" : `Please pay ${formatCents(o.total_cents)} at the counter.`;
  await sendEmail({
    to: o.customer_email,
    subject: `${loc.name}: order #${o.order_number} is ready`,
    html: `<!doctype html><html><body style="margin:0;background:#F5F1EA;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1A1714">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
<p style="font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#B8431E;margin:0">${escapeHtml(loc.name)}</p>
<h1 style="font-family:Georgia,serif;font-weight:400;font-size:30px;margin:8px 0 12px">Order #${o.order_number} is ready.</h1>
<p>${escapeHtml(first)}, your food is waiting at the counter. ${pay}</p>
<p style="color:#6b625a;font-size:14px">${escapeHtml(address)}</p></div></body></html>`,
    text: `${first}, order #${o.order_number} is ready at the counter. ${pay}\n${loc.name}, ${address}`,
  });
}

/**
 * Cancel card orders nobody finished paying for. The PaymentIntent is
 * cancelled first; if Stripe says it was paid after all, the payment is
 * applied instead.
 */
export async function cleanUpAbandonedOrders(olderThanMinutes = 60) {
  const db = createServiceClient();
  const { data, error } = await db
    .from("orders")
    .select("id, stripe_payment_intent_id")
    .eq("payment_method", "card")
    .eq("status", "received")
    .in("payment_status", ["pending", "failed"])
    .lt("created_at", new Date(Date.now() - olderThanMinutes * 60_000).toISOString())
    .limit(50);
  if (error) throw error;
  let cancelled = 0;
  for (const o of data) {
    try {
      if (o.stripe_payment_intent_id) {
        let intent = await stripe().paymentIntents.retrieve(o.stripe_payment_intent_id);
        if (intent.status === "processing") continue;
        if (intent.status !== "succeeded" && intent.status !== "canceled") {
          intent = await stripe().paymentIntents.cancel(intent.id, { cancellation_reason: "abandoned" });
        }
        if (intent.status === "succeeded") {
          const paid = await applyPaymentIntent(intent);
          if (paid) await sendOrderConfirmation(paid.orderId, paid.token);
          continue;
        }
      }
      const { data: done } = await db.rpc("cancel_abandoned_order", { p_order: o.id });
      if (done) cancelled++;
    } catch (e) {
      console.error("[cleanup]", o.id, (e as Error).message); // retried on the next run
    }
  }
  return { checked: data.length, cancelled };
}
