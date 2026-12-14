/**
 * Zod schemas shared by admin forms (client) and Server Actions (server).
 * The server always re-validates; the client copy is only for fast feedback.
 * Limits mirror the database check constraints.
 */
import { z } from "zod";
import { ALLERGENS, DIETARY_TAGS, PREP_STATIONS } from "@/domain/menu-tags";
import { parseDollarsToCents } from "@/domain/money";
import { SLUG_PATTERN } from "@/domain/slug";

const trimmed = (max: number, label: string) =>
  z.string().trim().max(max, `${label} must be ${max} characters or fewer`);

const requiredText = (max: number, label: string) => trimmed(max, label).min(1, `${label} is required`);

const slug = (max: number) =>
  z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "URL handle is required")
    .max(max)
    .regex(SLUG_PATTERN, "Use lowercase letters, numbers and single dashes");

/** "14.99" -> 1499. `allowNegative` for modifier deltas ("-1.00" = discount). */
export const dollars = ({ min = 0, max = 10_000, allowNegative = false } = {}) =>
  z.string().transform((v, ctx) => {
    const cents = parseDollarsToCents(v);
    if (cents == null) {
      ctx.addIssue({ code: "custom", message: "Enter an amount like 12.99" });
      return z.NEVER;
    }
    const lo = allowNegative ? -max * 100 : min * 100;
    if (cents < lo || cents > max * 100) {
      ctx.addIssue({ code: "custom", message: `Must be between $${lo / 100} and $${max}` });
      return z.NEVER;
    }
    return cents;
  });

const optionalTime = z
  .string()
  .trim()
  .regex(/^$|^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour time, e.g. 15:30")
  .transform((v) => v || null);

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour time, e.g. 15:30");

export const IMAGE_PATH_PATTERN = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webp|jpg)$/;

// ---------------------------------------------------------------------------

export const categorySchema = z
  .object({
    name: requiredText(80, "Name"),
    slug: slug(80),
    description: trimmed(500, "Description"),
    isActive: z.boolean(),
    availableFrom: optionalTime,
    availableTo: optionalTime,
  })
  .refine((v) => (v.availableFrom === null) === (v.availableTo === null), {
    path: ["availableTo"],
    message: "Set both start and end, or neither",
  })
  .refine((v) => v.availableFrom === null || v.availableFrom !== v.availableTo, {
    path: ["availableTo"],
    message: "Start and end can't be the same",
  });
export type CategoryInput = z.input<typeof categorySchema>;

export const itemSchema = z.object({
  categoryId: z.uuid("Choose a category"),
  name: requiredText(120, "Name"),
  slug: slug(120),
  description: trimmed(1000, "Description"),
  price: dollars(),
  imagePath: z.string().regex(IMAGE_PATH_PATTERN).nullable(),
  imageAlt: trimmed(200, "Image description"),
  isAvailable: z.boolean(),
  allergens: z.array(z.enum(ALLERGENS)).max(ALLERGENS.length),
  dietaryTags: z.array(z.enum(DIETARY_TAGS)).max(DIETARY_TAGS.length),
  calories: z
    .string()
    .trim()
    .regex(/^$|^\d{1,5}$/, "Whole number")
    .transform((v) => (v === "" ? null : Number(v)))
    .refine((v) => v === null || v <= 10000, "Max 10,000"),
  isCombo: z.boolean(),
  taxExempt: z.boolean(),
  prepStation: z.enum(PREP_STATIONS),
  modifierGroupIds: z.array(z.uuid()).max(20, "At most 20 modifier groups"),
});
export type ItemInput = z.input<typeof itemSchema>;

export const modifierGroupSchema = z
  .object({
    name: requiredText(80, "Name"),
    minSelect: z.number().int().min(0).max(20),
    maxSelect: z.number().int().min(1).max(20),
    options: z
      .array(
        z.object({
          id: z.uuid().optional(),
          name: requiredText(80, "Option name"),
          price: dollars({ max: 1000, allowNegative: true }),
          isAvailable: z.boolean(),
        }),
      )
      .min(1, "Add at least one option")
      .max(50),
  })
  .refine((v) => v.maxSelect >= v.minSelect, { path: ["maxSelect"], message: "Max must be at least min" })
  .refine((v) => v.minSelect <= v.options.length, {
    path: ["minSelect"],
    message: "Min can't exceed the number of options",
  });
export type ModifierGroupInput = z.input<typeof modifierGroupSchema>;

export const scheduleSchema = z
  .object({
    name: requiredText(80, "Name"),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1, "Pick at least one day").max(7),
    startTime: time,
    endTime: time,
    isActive: z.boolean(),
    prices: z
      .array(z.object({ itemId: z.uuid(), price: dollars() }))
      .max(500)
      .refine((p) => new Set(p.map((x) => x.itemId)).size === p.length, "Each item can appear once"),
  })
  .refine((v) => v.startTime !== v.endTime, { path: ["endTime"], message: "Start and end can't be the same" });
export type ScheduleInput = z.input<typeof scheduleSchema>;

const ids = z.array(z.uuid()).min(1, "Select at least one item").max(500);

export const bulkItemsSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("set_available"), ids, value: z.boolean() }),
  z.object({ action: z.literal("move"), ids, categoryId: z.uuid() }),
  z.object({
    action: z.literal("adjust_price"),
    ids,
    percent: z.number().min(-90).max(500),
    roundCents: z.union([z.literal(1), z.literal(5), z.literal(10), z.literal(25), z.literal(50), z.literal(100)]),
  }),
  z.object({ action: z.literal("delete"), ids }),
]);
export type BulkItemsInput = z.input<typeof bulkItemsSchema>;

export const reorderSchema = z.array(z.uuid()).min(1).max(1000);
