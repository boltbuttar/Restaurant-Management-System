import "server-only";
import Stripe from "stripe";

/**
 * Stripe is optional: without keys, checkout offers pay-at-counter only.
 * Card data never touches this app (Payment Element runs in Stripe's iframe),
 * which keeps us in PCI SAQ-A scope.
 */
export function isStripeConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
}

let client: Stripe | undefined;
export function stripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  client ??= new Stripe(key, { maxNetworkRetries: 2, appInfo: { name: "restaurant-os" } });
  return client;
}
