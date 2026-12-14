/** Checkout input, validated in the browser for UX and again on the server. */
import { z } from "zod";
import { MAX_CART_LINES, MAX_LINE_QUANTITY } from "@/domain/cart";

export const cartLineSchema = z.object({
  itemId: z.uuid(),
  optionIds: z.array(z.uuid()).max(30),
  quantity: z.int().min(1).max(MAX_LINE_QUANTITY),
  notes: z.string().trim().max(200).optional(),
});

export const tipSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("percent"), percent: z.number().min(0).max(100) }),
  z.object({ kind: z.literal("amount"), cents: z.int().min(0).max(100_000) }),
]);

/** "(512) 555-0142" / "512.555.0142" / "+1 512 555 0142" -> "+15125550142" */
export function normalizeUsPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return /^[2-9]\d{9}$/.test(ten) ? `+1${ten}` : null;
}

export const quoteSchema = z.object({
  lines: z.array(cartLineSchema).min(1, "Your bag is empty.").max(MAX_CART_LINES),
  tip: tipSchema,
  /** null = ASAP, else an ISO time from the offered slots. */
  pickupAt: z.iso.datetime().nullable(),
});

export const checkoutSchema = quoteSchema.extend({
  name: z.string().trim().min(1, "Enter your name.").max(100),
  email: z.email("Enter a valid email.").max(254),
  phone: z
    .string()
    .trim()
    .max(30)
    .transform((v, ctx) => {
      if (!v) return null;
      const n = normalizeUsPhone(v);
      if (!n) ctx.addIssue({ code: "custom", message: "Enter a 10-digit US phone number, or leave it blank." });
      return n;
    }),
  notes: z.string().trim().max(500).optional(),
  marketingOptIn: z.boolean().default(false),
  paymentMethod: z.enum(["card", "counter"]),
  /** What the guest saw; if the server's total differs, we stop and re-show. */
  expectedTotalCents: z.int().min(0),
});

export type QuoteInput = z.input<typeof quoteSchema>;
export type CheckoutInput = z.input<typeof checkoutSchema>;
