"use client";
/** Stripe's Payment Element. Card details go straight to Stripe and never touch our server. */
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { useState } from "react";
import { formatCents } from "@/domain/money";

let stripePromise: Promise<Stripe | null> | null = null;
const getStripe = (key: string) => (stripePromise ??= loadStripe(key));

type Props = {
  clientSecret: string;
  totalCents: number;
  /** Where banks that need a redirect send the guest back to. */
  returnPath: string;
  onPaid: (paymentIntentId: string) => void;
};

export function CardPayment({ stripeKey, ...props }: Props & { stripeKey: string }) {
  return (
    <Elements
      stripe={getStripe(stripeKey)}
      options={{
        clientSecret: props.clientSecret,
        appearance: {
          theme: "stripe",
          variables: { colorPrimary: "#8F3D22", colorBackground: "#fffdf8", colorText: "#2E2C1F", borderRadius: "0px", fontFamily: "system-ui, sans-serif" },
        },
      }}
    >
      <PayForm {...props} />
    </Elements>
  );
}

function PayForm({ totalCents, returnPath, onPaid }: Props) {
  const stripe = useStripe();
  const elements = useElements();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    setError(null);
    const result = await stripe.confirmPayment({ elements, confirmParams: { return_url: `${window.location.origin}${returnPath}` }, redirect: "if_required" });
    if (result.error) {
      setError(result.error.message ?? "Payment failed. Please try another card.");
      setBusy(false);
      return;
    }
    onPaid(result.paymentIntent.id);
  }

  return (
    <form onSubmit={pay} className="mt-6 space-y-6">
      <PaymentElement options={{ layout: "tabs" }} />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <button type="submit" disabled={!stripe || busy} className="flex h-14 w-full items-center justify-center bg-char text-lg font-medium text-cream hover:bg-ember disabled:bg-smoke">
        {busy ? "Processing…" : `Pay ${formatCents(totalCents)}`}
      </button>
    </form>
  );
}
