import { z } from "zod";

export const STAFF_ROLES = ["owner", "manager", "chef", "waiter", "cashier"] as const;

export const ROLE_DESCRIPTIONS: Record<(typeof STAFF_ROLES)[number], string> = {
  owner: "Everything, including staff, settings and refunds. MFA required.",
  manager: "Menu, orders, reservations, reports. MFA required.",
  chef: "Kitchen display; can mark items sold out.",
  waiter: "Tables, walk-ins and dine-in orders.",
  cashier: "Pickup orders and taking payment at the counter.",
};

export const inviteStaffSchema = z.object({
  email: z.email("Enter a valid email").trim().toLowerCase().max(254),
  displayName: z.string().trim().min(1, "Name is required").max(80),
  role: z.enum(STAFF_ROLES),
});
export type InviteStaffInput = z.input<typeof inviteStaffSchema>;

export const updateStaffSchema = z.object({
  userId: z.uuid(),
  role: z.enum(STAFF_ROLES),
  isActive: z.boolean(),
});

export const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters")
  .max(128)
  .refine((p) => /[a-zA-Z]/.test(p) && /\d/.test(p), "Use letters and at least one number");
