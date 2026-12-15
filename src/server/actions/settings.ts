"use server";
/**
 * Restaurant settings. Money, rules and contact details are owner-only;
 * hours, closures and email wording are for managers too. Row-level security
 * enforces the same split. Every change refreshes the public site ("menu" tag).
 */
import { revalidatePath, updateTag } from "next/cache";
import { addDays, zonedTime } from "@/domain/availability";
import { NOTIFICATIONS, isNotificationKind, sampleValues } from "@/domain/notifications";
import { createClient } from "@/lib/supabase/server";
import {
  closureSchema, generalSchema, hoursSchema, orderingSchema, reservationRulesSchema, templateSchema,
  type ClosureInput, type GeneralInput, type HoursInput, type OrderingInput, type ReservationRulesInput, type TemplateInput,
} from "@/lib/validation/settings";
import type { Json } from "@/types/database";
import { dbError, fail, FORBIDDEN, ok, zodFieldErrors, type ActionResult } from "../action-result";
import { staffForAction } from "../auth";
import { isEmailConfigured, sendNotification } from "../email";
import { rateLimit } from "../rate-limit";

const FIX = "Please fix the highlighted fields.";
const SAVED = "Settings saved";

async function merge(locationId: string, settings: Json, rates?: { tax: number; service: number }): Promise<ActionResult> {
  const { error } = await (await createClient()).rpc("save_settings", {
    p_location: locationId, p_settings: settings, p_tax_bps: rates?.tax ?? null, p_service_bps: rates?.service ?? null,
  });
  if (error) return dbError(error);
  updateTag("menu");
  return ok(undefined, SAVED);
}

export async function saveGeneral(input: GeneralInput): Promise<ActionResult> {
  const staff = await staffForAction("owner");
  if (!staff) return FORBIDDEN;
  const p = generalSchema.safeParse(input);
  if (!p.success) return fail(FIX, zodFieldErrors(p.error));
  const v = p.data;
  if ((v.latitude === null) !== (v.longitude === null)) return fail(FIX, { longitude: "Enter both numbers, or neither." });
  const { error } = await (await createClient())
    .from("locations")
    .update({
      name: v.name, phone: v.phone, email: v.email, address_line1: v.addressLine1, address_line2: v.addressLine2 || null,
      city: v.city, region: v.region, postal_code: v.postalCode, latitude: v.latitude, longitude: v.longitude, timezone: v.timeZone,
    })
    .eq("id", staff.locationId)
    .select("id")
    .single();
  if (error) return dbError(error);
  return merge(staff.locationId, {
    website: {
      headline: v.headline, intro: v.intro, about: v.about,
      cuisines: v.cuisines.split(",").map((c) => c.trim()).filter(Boolean).slice(0, 5),
      priceRange: v.priceRange, googleUrl: v.googleUrl, instagramUrl: v.instagramUrl, facebookUrl: v.facebookUrl,
    },
  });
}

export async function saveOrdering(input: OrderingInput): Promise<ActionResult> {
  const staff = await staffForAction("owner");
  if (!staff) return FORBIDDEN;
  const p = orderingSchema.safeParse(input);
  if (!p.success) return fail(FIX, zodFieldErrors(p.error));
  const { taxRate, serviceCharge, ...settings } = p.data;
  return merge(staff.locationId, settings, { tax: taxRate, service: serviceCharge });
}

export async function saveReservationRules(input: ReservationRulesInput): Promise<ActionResult> {
  const staff = await staffForAction("owner");
  if (!staff) return FORBIDDEN;
  const p = reservationRulesSchema.safeParse(input);
  if (!p.success) return fail(FIX, zodFieldErrors(p.error));
  const { turn2, turn4, turn6, onlineWaitlist, ...reservations } = p.data;
  return merge(staff.locationId, { reservations, onlineWaitlist, turnTimes: { 2: turn2, 4: turn4, 6: turn6 } });
}

export async function saveHours(input: HoursInput): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  const p = hoursSchema.safeParse(input);
  if (!p.success) return fail(FIX, zodFieldErrors(p.error));
  const { error } = await (await createClient()).rpc("save_opening_hours", {
    p_location: staff.locationId,
    p_hours: p.data.map((h) => ({ weekday: h.weekday, opens_at: h.opensAt, closes_at: h.closesAt })),
  });
  if (error) return dbError(error);
  updateTag("menu");
  return ok(undefined, "Opening hours saved");
}

/** Closing a day doesn't cancel its bookings: people do that, so the answer says how many there are. */
export async function addClosure(input: ClosureInput): Promise<ActionResult<{ bookings: number }>> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  const p = closureSchema.safeParse(input);
  if (!p.success) return fail(FIX, zodFieldErrors(p.error));
  const db = await createClient();
  const { error } = await db.from("closures").insert({ location_id: staff.locationId, closed_on: p.data.date, reason: p.data.reason || null });
  if (error) return error.code === "23505" ? fail(FIX, { date: "This day is already on the list." }) : dbError(error);
  updateTag("menu");

  const { data: l } = await db.from("locations").select("timezone").eq("id", staff.locationId).single();
  const { data: booked } = await db.from("reservations").select("id").eq("location_id", staff.locationId).in("status", ["pending", "confirmed"])
    .gte("starts_at", zonedTime(p.data.date, 0, l!.timezone).toISOString())
    .lt("starts_at", zonedTime(addDays(p.data.date, 1), 0, l!.timezone).toISOString());
  return ok({ bookings: booked?.length ?? 0 }, "Day added");
}

export async function removeClosure(id: string): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) return fail("Unknown day.");
  const { error } = await (await createClient()).from("closures").delete().eq("id", id).eq("location_id", staff.locationId);
  if (error) return dbError(error);
  updateTag("menu");
  return ok(undefined, "Day removed");
}

// ------------------------------------------------------------------ emails
export async function saveTemplate(kind: string, input: TemplateInput): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (!isNotificationKind(kind)) return fail("Unknown email.");
  const p = templateSchema(kind).safeParse(input);
  if (!p.success) return fail(FIX, zodFieldErrors(p.error));
  const { isEnabled, ...text } = p.data;
  const { error } = await (await createClient()).from("notification_templates")
    .upsert({ location_id: staff.locationId, kind, is_enabled: isEnabled, ...text }, { onConflict: "location_id,kind" });
  if (error) return dbError(error);
  revalidatePath("/admin/settings/emails", "layout");
  return ok(undefined, "Email saved");
}

export async function resetTemplate(kind: string): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (!isNotificationKind(kind)) return fail("Unknown email.");
  const { error } = await (await createClient()).from("notification_templates").delete().eq("location_id", staff.locationId).eq("kind", kind);
  if (error) return dbError(error);
  revalidatePath("/admin/settings/emails", "layout");
  return ok(undefined, "Back to the original wording");
}

/** Sends the wording on screen, saved or not, with sample values. Only ever to the person asking. */
export async function sendTestEmail(kind: string, input: TemplateInput): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (!isNotificationKind(kind)) return fail("Unknown email.");
  const p = templateSchema(kind).safeParse(input);
  if (!p.success) return fail(FIX, zodFieldErrors(p.error));
  if (!staff.email) return fail("Your account has no email address.");
  if (!isEmailConfigured()) return fail("Email isn't set up yet. Add RESEND_API_KEY and EMAIL_FROM first (see README).");
  if (!(await rateLimit("test-email", staff.userId, 10, 3600))) return fail("That's 10 test emails this hour. Try again later.");
  const { restaurant, ...values } = sampleValues(kind); // the real name is filled in
  void restaurant;
  const r = await sendNotification({
    locationId: staff.locationId, kind, to: staff.email, values, draft: p.data,
    details: { html: `<p style="font-size:14px;color:#554e41">Test of “${NOTIFICATIONS[kind].label}”. Real emails show the details and links here.</p>`, text: "This is a test." },
  });
  return r.status === "sent" ? ok(undefined, `Test sent to ${staff.email}`) : fail(`The test wasn't sent: ${r.error ?? "unknown error"}`);
}
