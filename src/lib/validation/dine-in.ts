/** Orders at the table and the waitlist, validated in the browser for UX and again on the server. */
import { z } from "zod";
import { MAX_CART_LINES } from "@/domain/cart";
import { cartLineSchema, normalizeUsPhone, tipSchema } from "./checkout";

/** Where an order comes from: the table's QR code, staff on a visit, or a reservation link (pre-order). */
export const orderSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("table"), qr: z.string().regex(/^[0-9a-f]{32}$/) }),
  z.object({ kind: z.literal("visit"), id: z.uuid() }),
  z.object({ kind: z.literal("preorder"), token: z.string().regex(/^[A-Za-z0-9_-]{20,64}$/) }),
]);

export const tableQuoteSchema = z.object({
  source: orderSourceSchema,
  lines: z.array(cartLineSchema).min(1, "Add something first.").max(MAX_CART_LINES),
  tip: tipSchema,
});

export const tableOrderSchema = tableQuoteSchema.extend({
  name: z.string().trim().max(100).default(""),
  notes: z.string().trim().max(500).default(""),
  paymentMethod: z.enum(["card", "counter"]),
  expectedTotalCents: z.int().min(0),
});

export const waitlistSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(100),
  party: z.coerce.number("Enter the party size.").int("Enter the party size.").min(1, "At least 1 guest.").max(60, "That's too many for one table."),
  phone: z.string().trim().max(30).transform((v, ctx) => {
    if (!v) return null;
    const n = normalizeUsPhone(v);
    if (!n) ctx.addIssue({ code: "custom", message: "Enter a 10-digit US phone number, or leave it blank." });
    return n;
  }),
  email: z.union([z.literal(""), z.email().max(254)], "Enter a valid email, or leave it blank."),
  notes: z.string().trim().max(200).default(""),
});

export type OrderSource = z.infer<typeof orderSourceSchema>;
export type TableQuoteInput = z.input<typeof tableQuoteSchema>;
export type TableOrderInput = z.input<typeof tableOrderSchema>;
export type WaitlistInput = z.input<typeof waitlistSchema>;
