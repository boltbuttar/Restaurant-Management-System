"use server";
/**
 * Ordering at the table: guests through the QR code, staff on a guest's
 * behalf, and food pre-ordered with a reservation. As at checkout, only the
 * choices come from the browser; prices are computed here.
 */
import type { PricedLine, Totals } from "@/domain/cart";
import { createServiceClient } from "@/lib/supabase/service";
import { tableOrderSchema, tableQuoteSchema, type OrderSource, type TableOrderInput, type TableQuoteInput } from "@/lib/validation/dine-in";
import { fail, ok, zodFieldErrors, type ActionResult } from "../action-result";
import { priceAtTable } from "../dine-in";
import { cancelUnpayableOrder, createPaymentIntent, newTrackingToken, orderItems, orderTotals } from "../orders";
import { clientIp, rateLimit } from "../rate-limit";
import { isStripeConfigured } from "../stripe";

const DETAIL: Record<string, string> = {
  not_seated: "Nobody is checked in at this table yet. Please ask our team to seat you.",
  closed: "This reservation can't be changed online any more.",
  too_many_orders: "That's a lot of orders. Please ask your server to help.",
};

const subject = (s: OrderSource) => (s.kind === "table" ? s.qr : s.kind === "visit" ? s.id : s.token);

export type TableQuote = { lines: PricedLine[]; totals: Totals; lineErrors: { line: number; message: string }[] };

export async function quoteAtTable(input: TableQuoteInput): Promise<ActionResult<TableQuote>> {
  const p = tableQuoteSchema.safeParse(input);
  if (!p.success) return fail("Something in this order can't be read. Please remove it and add it again.");
  if (!(await rateLimit("table-quote", `${subject(p.data.source)}:${await clientIp()}`, 200, 600))) return fail("Too many requests. Please wait a minute.");
  const q = await priceAtTable(p.data.source, p.data.lines, p.data.tip);
  if (!q.ok && !q.priced) return fail(q.error);
  const { lines, totals } = q.priced!;
  return ok({ lines, totals, lineErrors: q.priced!.ok ? [] : q.priced!.errors }, q.ok ? undefined : q.error);
}

export type TableOrderPlaced = { orderNumber: number; totalCents: number; token: string; clientSecret: string | null };

export async function orderAtTable(input: TableOrderInput): Promise<ActionResult<TableOrderPlaced>> {
  const p = tableOrderSchema.safeParse(input);
  if (!p.success) return fail("Please check your order.", zodFieldErrors(p.error));
  const { source, ...d } = p.data;
  // Per table, not per address: everyone here shares the restaurant's Wi-Fi.
  if (!(await rateLimit("table-order", subject(source), 20, 600))) return fail("Too many orders in a short time. Please ask your server to help.");
  // Cards are for guests at the table. Staff take payment at the end; pre-orders are paid in the restaurant.
  const card = d.paymentMethod === "card";
  if (card && (source.kind !== "table" || !isStripeConfigured())) return fail("Card payments aren't available here. Pay at the end instead.");

  const q = await priceAtTable(source, d.lines, card ? d.tip : { kind: "none" });
  if (!q.ok) return fail(q.error);
  const { totals } = q.priced;
  if (totals.totalCents !== d.expectedTotalCents) {
    return fail("Prices or availability just changed. Please check the new total and send it again.", { total: "changed" });
  }

  const { token, hashHex } = newTrackingToken();
  const { data, error } = await createServiceClient().rpc("place_table_order", {
    p_location: q.locationId,
    p_qr: source.kind === "table" ? source.qr : null,
    p_visit: source.kind === "visit" ? source.id : null,
    p_manage_token: source.kind === "preorder" ? source.token : null,
    p_staff: q.staffId,
    p_order: { ...orderTotals(totals), customer_name: d.name, notes: d.notes || null, payment_method: d.paymentMethod },
    p_items: orderItems(q.priced.lines),
    p_token_hash: hashHex,
  });
  const order = data?.[0];
  if (error || !order) {
    const known = DETAIL[error?.details ?? ""];
    if (known) return fail(known);
    console.error("[table-order]", error?.code, error?.message);
    return fail("We couldn't send your order. Please try again, or ask your server.");
  }
  const placed = { orderNumber: order.order_number, totalCents: totals.totalCents, token };
  if (!card) return ok({ ...placed, clientSecret: null });

  try {
    const clientSecret = await createPaymentIntent({
      orderId: order.order_id, orderNumber: order.order_number, totalCents: totals.totalCents, email: null, locationName: q.locationName, token,
    });
    return ok({ ...placed, clientSecret });
  } catch (e) {
    console.error("[table-order] Stripe PaymentIntent failed:", (e as Error).message);
    await cancelUnpayableOrder(order.order_id);
    return fail("Card payments are unavailable right now. Nothing was charged. Please pay at the end instead.");
  }
}

export async function removePreorder(token: string, orderNumber: number): Promise<ActionResult> {
  if (!(await rateLimit("reserve-change", await clientIp(), 20, 3600))) return fail("Too many changes. Please call us.");
  const { error } = await createServiceClient().rpc("cancel_preorder", { p_token: String(token).slice(0, 64), p_number: Number(orderNumber) || 0 });
  if (!error) return ok(undefined);
  return fail(DETAIL[error.details ?? ""] ?? "We couldn't remove it. Please try again, or call us.");
}
