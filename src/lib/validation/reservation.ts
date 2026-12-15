/** Reservation input, validated in the browser for UX and again on the server. */
import { z } from "zod";
import { normalizeUsPhone } from "./checkout";

export const dateKey = z.iso.date("Choose a date.");
const party = z.coerce.number("Choose a party size.").int().min(1, "At least 1 guest.").max(60, "That's too many for one booking.");
const phone = (required: boolean) =>
  z.string().trim().max(30).transform((v, ctx) => {
    if (!v && !required) return null;
    const n = normalizeUsPhone(v);
    if (!n) ctx.addIssue({ code: "custom", message: "Enter a 10-digit US phone number." });
    return n;
  });

export const availabilitySchema = z.object({ date: dateKey, party, token: z.string().max(64).optional() });

export const floorSchema = z.object({ party, at: z.iso.datetime() });

export const bookingSchema = z.object({
  party,
  at: z.iso.datetime("Choose a time."),
  name: z.string().trim().min(1, "Enter your name.").max(100),
  email: z.email("Enter a valid email.").max(254),
  // Required: it's how we reach a guest whose table is waiting.
  phone: phone(true),
  notes: z.string().trim().max(500).default(""),
  /** The table the guest chose; null = we choose one. */
  tableId: z.uuid().nullable().default(null),
});

export const changeSchema = bookingSchema.pick({ party: true, at: true, notes: true });

export const staffReservationSchema = z.object({
  party,
  date: dateKey,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time."),
  durationMinutes: z.coerce.number("Enter the length.").int().min(30, "At least 30 minutes.").max(480, "8 hours at most."),
  name: z.string().trim().min(1, "Enter the guest's name.").max(100),
  email: z.union([z.literal(""), z.email().max(254)], "Enter a valid email, or leave it blank."),
  phone: phone(false),
  notes: z.string().trim().max(500),
  staffNotes: z.string().trim().max(500),
  /** Empty = choose the best free table. */
  tableIds: z.array(z.uuid()).max(10),
  notify: z.boolean(),
});

export const GRID = { columns: 24, rows: 16 } as const;

export const floorPlanSchema = z
  .array(
    z
      .object({
        id: z.uuid(),
        label: z.string().trim().min(1, "Every table needs a name.").max(12),
        area: z.string().trim().min(1, "Every table needs an area.").max(40),
        seats_min: z.int("Enter the number of guests.").min(1).max(40),
        seats_max: z.int("Enter the number of guests.").min(1).max(40),
        shape: z.enum(["square", "round"]),
        x: z.int().min(0),
        y: z.int().min(0),
        w: z.int().min(2).max(12),
        h: z.int().min(2).max(12),
        is_bookable: z.boolean(),
      })
      .refine((t) => t.seats_min <= t.seats_max, "Minimum guests can't be more than maximum guests.")
      .refine((t) => t.x + t.w <= GRID.columns && t.y + t.h <= GRID.rows, "A table is outside the floor."),
  )
  .max(150)
  .superRefine((tables, ctx) => {
    const seen = new Set<string>();
    for (const t of tables) {
      const k = t.label.toLowerCase();
      if (seen.has(k)) ctx.addIssue({ code: "custom", message: `Two tables are called “${t.label}”.` });
      seen.add(k);
    }
  });

export type BookingInput = z.input<typeof bookingSchema>;
export type ChangeInput = z.input<typeof changeSchema>;
export type StaffReservationInput = z.input<typeof staffReservationSchema>;
export type FloorPlanInput = z.input<typeof floorPlanSchema>;
