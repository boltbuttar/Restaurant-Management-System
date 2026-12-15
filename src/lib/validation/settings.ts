/** Settings input, validated in the browser for UX and again on the server. */
import { z } from "zod";
import { unknownPlaceholders, type NotificationKind } from "@/domain/notifications";
import { timeToMinutes } from "@/domain/schedule";
import { normalizeUsPhone } from "./checkout";
import { dateKey } from "./reservation";

export const US_TIME_ZONES = [
  ["America/New_York", "Eastern"],
  ["America/Chicago", "Central"],
  ["America/Denver", "Mountain"],
  ["America/Phoenix", "Arizona (no daylight saving)"],
  ["America/Los_Angeles", "Pacific"],
  ["America/Anchorage", "Alaska"],
  ["Pacific/Honolulu", "Hawaii"],
] as const;

const text = (max: number) => z.string().trim().max(max, `${max} characters at most.`);
/** Empty, or a full https:// address (so it can never be a javascript: link). */
const link = z.union([z.literal(""), z.url({ protocol: /^https$/, message: "Enter a full address starting with https://" }).max(300)], "Enter a full address starting with https://");
const coordinate = (limit: number) =>
  z.string().trim().refine((v) => v === "" || (/^-?\d{1,3}(\.\d+)?$/.test(v) && Math.abs(Number(v)) <= limit), "Enter a number such as 30.267153.")
    .transform((v) => (v === "" ? null : Number(v)));
const int = (min: number, max: number) => z.coerce.number("Enter a number.").int("Enter a whole number.").min(min, `${min} or more.`).max(max, `${max} at most.`);
/** "8.875" percent -> 887.5 basis points. */
const percent = (maxBps: number, decimals: number) =>
  z.string().trim().refine((v) => /^\d{1,2}(\.\d+)?$/.test(v) && (v.split(".")[1]?.length ?? 0) <= decimals && Number(v) * 100 <= maxBps, `Enter a percentage from 0 to ${maxBps / 100}, with up to ${decimals} decimals.`)
    .transform((v) => Math.round(Number(v) * 10_000) / 100);

export const generalSchema = z.object({
  name: text(120).min(1, "Enter the restaurant's name."),
  phone: z.string().trim().transform((v, ctx) => {
    const n = normalizeUsPhone(v);
    if (!n) ctx.addIssue({ code: "custom", message: "Enter a 10-digit US phone number." });
    return n ?? "";
  }),
  email: z.email("Enter a valid email.").max(254),
  addressLine1: text(120).min(1, "Enter the street address."),
  addressLine2: text(120),
  city: text(80).min(1, "Enter the city."),
  region: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Two letters, such as TX."),
  postalCode: z.string().trim().regex(/^\d{5}(-\d{4})?$/, "Enter a ZIP code."),
  latitude: coordinate(90),
  longitude: coordinate(180),
  timeZone: z.enum(US_TIME_ZONES.map(([z]) => z) as [string, ...string[]], "Choose a time zone."),
  headline: text(80).min(1, "Enter a headline."),
  intro: text(240),
  about: text(5000),
  cuisines: text(120),
  priceRange: z.enum(["$", "$$", "$$$", "$$$$"]),
  googleUrl: link,
  instagramUrl: link,
  facebookUrl: link,
});
export type GeneralInput = z.input<typeof generalSchema>;

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time.");
const DAY = 24 * 60, WEEK = 7 * DAY;

export const hoursSchema = z
  .array(z.object({ weekday: z.int().min(0).max(6), opensAt: time, closesAt: time }))
  .max(28)
  .superRefine((rows, ctx) => {
    const spans = rows.flatMap((r, i) => {
      if (!time.safeParse(r.opensAt).success || !time.safeParse(r.closesAt).success) return [];
      const from = r.weekday * DAY + timeToMinutes(r.opensAt);
      const length = (timeToMinutes(r.closesAt) - timeToMinutes(r.opensAt) + DAY) % DAY;
      if (length === 0) ctx.addIssue({ code: "custom", path: [i], message: "Opening and closing time are the same." });
      return length ? [{ i, from, to: from + length }] : [];
    });
    for (const a of spans) {
      for (const b of spans) {
        // Shifted by a week too: Saturday night may run into Sunday.
        if (a.i < b.i && [-WEEK, 0, WEEK].some((w) => a.from < b.to + w && b.from + w < a.to)) {
          ctx.addIssue({ code: "custom", path: [b.i], message: "These hours overlap with others." });
        }
      }
    }
  });
export type HoursInput = z.input<typeof hoursSchema>;

export const closureSchema = z.object({ date: dateKey, reason: text(200) });
export type ClosureInput = z.input<typeof closureSchema>;

export const orderingSchema = z.object({
  taxRate: percent(2500, 4),
  serviceCharge: percent(3000, 2),
  onlineOrdering: z.boolean(),
  tableOrdering: z.boolean(),
  pickupLeadMinutes: int(5, 180),
  slotIntervalMinutes: z.coerce.number().pipe(z.union([z.literal(5), z.literal(10), z.literal(15), z.literal(20), z.literal(30)])),
  pickupHorizonHours: int(1, 72),
  lateOrderMinutes: int(5, 120),
});
export type OrderingInput = z.input<typeof orderingSchema>;

export const reservationRulesSchema = z.object({
  enabled: z.boolean(),
  onlineWaitlist: z.boolean(),
  leadMinutes: int(0, 10_080),
  horizonDays: int(1, 365),
  slotMinutes: z.coerce.number().pipe(z.union([z.literal(15), z.literal(30), z.literal(60)])),
  autoConfirmMaxParty: int(0, 60),
  maxCoversPerSlot: int(0, 1000),
  lastSeatingMinutes: int(0, 240),
  /** Minutes a party of up to 2, up to 4 and larger keeps the table. */
  turn2: int(30, 480),
  turn4: int(30, 480),
  turn6: int(30, 480),
});
export type ReservationRulesInput = z.input<typeof reservationRulesSchema>;

/** Wording of one email; only placeholders that email can fill are accepted. */
export const templateSchema = (kind: NotificationKind) => {
  const field = (max: number) =>
    text(max).min(1, "This can't be empty.").superRefine((v, ctx) => {
      const unknown = unknownPlaceholders(kind, v);
      if (unknown.length) ctx.addIssue({ code: "custom", message: `${unknown.join(", ")} can't be used here.` });
    });
  return z.object({ subject: field(120), heading: field(120), body: field(1000), isEnabled: z.boolean() });
};
export type TemplateInput = { subject: string; heading: string; body: string; isEnabled: boolean };
