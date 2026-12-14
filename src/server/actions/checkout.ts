"use server";
/**
 * Public checkout actions. Nothing from the browser is trusted except the
 * guest's choices: prices, tax, availability and pickup times are recomputed
 * from the database every time.
 */
import { after } from "next/server";
import type { Totals, PricedLine } from "@/domain/cart";
import { checkoutSchema, quoteSchema, type CheckoutInput, type QuoteInput } from "@/lib/validation/checkout";
import { fail, ok, zodFieldErrors, type ActionResult } from "../action-result";
import { cancelUnpayableOrder, createOrder, createPaymentIntent, quote, sendOrderConfirmation } from "../orders";
import { clientIp, rateLimit } from "../rate-limit";
import { isStripeConfigured } from "../stripe";

export type QuoteResult = { lines: PricedLine[]; totals: Totals; pickupAt: string; lineErrors: { line: number; message: string }[] };

export async function quoteCart(input: QuoteInput): Promise<ActionResult<QuoteResult>> {
  const parsed = quoteSchema.safeParse(input);
  if (!parsed.success) return fail("Your bag has something we can't read. Please remove it and add it again.");
  if (!(await rateLimit("quote", await clientIp(), 120, 600))) return fail("Too many requests. Please wait a minute.");
  const q = await quote(parsed.data.lines, parsed.data.tip, parsed.data.pickupAt);
  if (!q.ok) {
    if (q.priced) {
      return ok({ lines: q.priced.lines, totals: q.priced.totals, pickupAt: "", lineErrors: q.priced.ok ? [] : q.priced.errors }, q.error);
    }
    return fail(q.error);
  }
  return ok({ lines: q.priced.lines, totals: q.priced.totals, pickupAt: q.pickupAt.toISOString(), lineErrors: [] });
}

export type PlacedOrder = { token: string; orderNumber: number; totalCents: number; clientSecret: string | null };

export async function placeOrder(input: CheckoutInput): Promise<ActionResult<PlacedOrder>> {
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) return fail("Please check the highlighted fields.", zodFieldErrors(parsed.error));
  const d = parsed.data;

  if (!(await rateLimit("checkout", await clientIp(), 10, 600))) {
    return fail("Too many orders from this connection. Please wait a few minutes or call us.");
  }
  if (d.paymentMethod === "card" && !isStripeConfigured()) return fail("Card payments aren't available. Choose pay at the counter.");

  // Tips are taken online only with card payment; at the counter the guest tips there.
  const tip = d.paymentMethod === "card" ? d.tip : ({ kind: "none" } as const);
  const q = await quote(d.lines, tip, d.pickupAt);
  if (!q.ok) return fail(q.error);
  if (q.priced.totals.totalCents !== d.expectedTotalCents) {
    return fail("Prices or availability changed while you were checking out. Please review your total and try again.", { total: "changed" });
  }

  let order: Awaited<ReturnType<typeof createOrder>>;
  try {
    order = await createOrder({
      quote: q,
      customer: { name: d.name, email: d.email, phone: d.phone, marketingOptIn: d.marketingOptIn },
      notes: d.notes,
      paymentMethod: d.paymentMethod,
    });
  } catch (e) {
    console.error("[checkout] place_order failed:", (e as Error).message);
    return fail("We couldn't place your order. Nothing was charged. Please try again.");
  }

  const totalCents = q.priced.totals.totalCents;
  if (d.paymentMethod === "counter") {
    after(() => sendOrderConfirmation(order.orderId, order.token));
    return ok({ token: order.token, orderNumber: order.orderNumber, totalCents, clientSecret: null });
  }

  try {
    const clientSecret = await createPaymentIntent({
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      totalCents,
      email: d.email,
      locationName: q.menu.location.name,
      token: order.token,
    });
    return ok({ token: order.token, orderNumber: order.orderNumber, totalCents, clientSecret });
  } catch (e) {
    console.error("[checkout] Stripe PaymentIntent failed:", (e as Error).message);
    await cancelUnpayableOrder(order.orderId);
    return fail("Card payments are unavailable right now. Nothing was charged. Please choose pay at the counter.");
  }
}
