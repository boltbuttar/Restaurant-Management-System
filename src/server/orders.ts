import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { priceCart, type PriceCartResult, type TipChoice } from "@/domain/cart";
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

export async function createOrder(input: NewOrder) {
  const { quote: q } = input;
  const { token, hashHex } = newTrackingToken();
  const t = q.priced.totals;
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
      subtotal_cents: t.subtotalCents,
      service_charge_cents: t.serviceChargeCents,
      tax_cents: t.taxCents,
      tip_cents: t.tipCents,
      total_cents: t.totalCents,
      payment_method: input.paymentMethod,
    },
    p_items: q.priced.lines.map((l) => ({
      menu_item_id: l.itemId,
      name: l.name,
      unit_price_cents: l.unitPriceCents,
      quantity: l.quantity,
      modifiers: l.modifiers,
      notes: l.notes,
      prep_station: l.prepStation,
      tax_exempt: l.taxExempt,
    })),
    p_token_hash: hashHex,
  });
  if (error || !data?.[0]) throw error ?? new Error("place_order returned nothing");
  return { orderId: data[0].order_id, orderNumber: data[0].order_number, token };
}

/**
 * Create the PaymentIntent for a card order. The idempotency key makes a
 * retried request return the same intent instead of charging twice.
 */
export async function createPaymentIntent(order: { orderId: string; orderNumber: number; totalCents: number; email: string; locationName: string; token: string }) {
  const intent = await stripe().paymentIntents.create(
    {
      amount: order.totalCents,
      currency: "usd",
      automatic_payment_methods: { enabled: true },
      receipt_email: order.email,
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
