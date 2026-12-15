import type { Metadata } from "next";
import { CheckoutForm } from "@/components/site/checkout-form";
import { getPublicMenu } from "@/server/public-menu";
import { isStripeConfigured } from "@/server/stripe";

export const metadata: Metadata = { title: "Checkout", robots: { index: false, follow: false } };

export default async function CheckoutPage() {
  const menu = await getPublicMenu();
  if (!menu || !menu.location.ordering.enabled) {
    return <p className="mx-auto max-w-2xl px-5 py-32 text-center text-smoke">Online ordering is paused right now. Please call us to order.</p>;
  }
  const stripeKey = isStripeConfigured() ? process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY! : null;
  return (
    <div className="mx-auto max-w-[88rem] px-5 sm:px-[5%] py-12">
      <h1 className="mb-10 font-display text-5xl tracking-tight sm:text-6xl">Checkout</h1>
      <CheckoutForm
        hours={menu.hours}
        closures={menu.closures}
        timeZone={menu.location.timezone}
        ordering={menu.location.ordering}
        stripeKey={stripeKey}
        restaurantName={menu.location.name}
      />
    </div>
  );
}
