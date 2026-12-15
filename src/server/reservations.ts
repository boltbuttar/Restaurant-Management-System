import "server-only";
import { createHash, createHmac } from "node:crypto";
import { addDays, availableSlots, formatDay, guests, maxOnlineParty, zonedTime, type BookingLoad, type Slot } from "@/domain/availability";
import { formatClock, localDateKey } from "@/domain/hours";
import { publicEnv } from "@/lib/env";
import { formatAddress, formatUsPhone } from "@/lib/format";
import { createPublicClient } from "@/lib/supabase/public";
import { createServiceClient } from "@/lib/supabase/service";
import type { ReservationStatus } from "@/types/database";
import { escapeHtml, sendEmail } from "./email";
import type { PublicMenu } from "./public-menu";

// --------------------------------------------------------- manage link token
/**
 * The guest's link token is derived from the reservation id with a server
 * key, so any later email (reminder, change) can carry the same working link
 * while the database only ever holds its SHA-256.
 */
export function manageToken(reservationId: string) {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("SUPABASE_SECRET_KEY is not set");
  const key = createHmac("sha256", secret).update("reservation-links:v1").digest();
  return createHmac("sha256", key).update(reservationId).digest("base64url");
}
export const tokenHash = (token: string) => `\\x${createHash("sha256").update(token, "utf8").digest("hex")}`;

export type GuestReservation = {
  id: string;
  status: ReservationStatus;
  party_size: number;
  starts_at: string;
  guest_name: string;
  notes: string | null;
};

export async function getGuestReservation(token: string): Promise<GuestReservation | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const { data, error } = await createPublicClient().rpc("get_reservation", { p_token: token });
  if (error) throw error;
  return (data as GuestReservation | null) ?? null;
}

// -------------------------------------------------------------- availability
export async function loadSlots(
  menu: PublicMenu,
  q: { party: number; dateKey: string; ignoreId?: string; graceMinutes?: number },
  now = new Date(),
): Promise<{ slots: Slot[]; maxParty: number }> {
  const { timezone: timeZone, reservations: rules, id } = menu.location;
  const today = localDateKey(now, timeZone);
  // Never query for dates we wouldn't offer anyway.
  if (q.dateKey < today || q.dateKey > addDays(today, rules.horizonDays)) return { slots: [], maxParty: 0 };
  const { data, error } = await createServiceClient().rpc("get_booking_load", {
    p_location: id,
    p_from: zonedTime(q.dateKey, 0, timeZone).toISOString(),
    // Bookings late in the evening run past midnight.
    p_to: new Date(zonedTime(addDays(q.dateKey, 1), 0, timeZone).getTime() + 8 * 3_600_000).toISOString(),
    p_ignore: q.ignoreId ?? null,
  });
  if (error) throw error;
  const load = data as unknown as BookingLoad;
  const slots = availableSlots(
    { hours: menu.hours, closures: new Set(menu.closures), timeZone, now, load, party: q.party, dateKey: q.dateKey, graceMinutes: q.graceMinutes },
    rules,
  );
  return { slots, maxParty: maxOnlineParty(load) };
}

// -------------------------------------------------------------------- emails
export type ReservationEmail = "requested" | "confirmed" | "changed" | "cancelled" | "declined" | "reminder";

const COPY: Record<ReservationEmail, { subject: string; headline: string; body: string }> = {
  requested: {
    subject: "We got your reservation request",
    headline: "We got your request.",
    body: "We confirm larger parties by hand, and we're holding a table for you meanwhile. You'll get another email once it's confirmed.",
  },
  confirmed: {
    subject: "Your table is booked",
    headline: "Your table is booked.",
    body: "We look forward to seeing you. If you're running late, please call us.",
  },
  changed: { subject: "Your reservation changed", headline: "Your reservation changed.", body: "Here are the new details." },
  cancelled: { subject: "Your reservation is cancelled", headline: "Your reservation is cancelled.", body: "We hope to see you another time." },
  declined: {
    subject: "We couldn't confirm your reservation",
    headline: "We can't fit you in this time.",
    body: "We're sorry. Please try another time, or call us and we'll do our best.",
  },
  reminder: {
    subject: "See you tomorrow",
    headline: "See you tomorrow.",
    body: "Plans changed? Please change or cancel below, so someone else can have the table.",
  },
};

/** Best effort: a failed email never undoes a booking. */
export async function sendReservationEmail(reservationId: string, kind: ReservationEmail): Promise<void> {
  const db = createServiceClient();
  const { data: r, error } = await db.from("reservations").select("*").eq("id", reservationId).single();
  if (error || !r) {
    console.error("[email] reservation not found", reservationId, error?.message);
    return;
  }
  if (!r.guest_email) return;
  const { data: loc } = await db
    .from("locations")
    .select("name, phone, address_line1, address_line2, city, region, postal_code, timezone")
    .eq("id", r.location_id)
    .single();
  if (!loc) return;

  const gone = kind === "cancelled" || kind === "declined";
  let link = `${publicEnv().NEXT_PUBLIC_SITE_URL}/reserve`;
  if (!gone) {
    // Bookings taken by phone get their link with the first email.
    const token = manageToken(r.id);
    const { error: hashError } = await db.from("reservations").update({ manage_token_hash: tokenHash(token) }).eq("id", r.id);
    if (hashError) {
      console.error("[email] could not set the manage link:", hashError.message);
      return;
    }
    link = `${publicEnv().NEXT_PUBLIC_SITE_URL}/reservation/${token}`;
  }

  const c = COPY[kind];
  const at = new Date(r.starts_at);
  const when = `${formatDay(at, loc.timezone)} at ${formatClock(at, loc.timezone)}`;
  const a = formatAddress({ addressLine1: loc.address_line1, addressLine2: loc.address_line2, city: loc.city, region: loc.region, postalCode: loc.postal_code });
  const address = [a.street, a.cityLine].filter(Boolean).join(", ");
  const phone = formatUsPhone(loc.phone);
  const first = r.guest_name.split(" ")[0];
  const button = gone ? "Book another time" : "Change or cancel";

  const html = `<!doctype html><html><body style="margin:0;background:#F5F1EA;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1A1714">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
<p style="font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#B8431E;margin:0">${escapeHtml(loc.name)}</p>
<h1 style="font-family:Georgia,serif;font-weight:400;font-size:30px;margin:8px 0 12px">${c.headline}</h1>
<p>Hi ${escapeHtml(first)}. ${c.body}</p>
<p style="border-top:1px solid #e3ddd3;border-bottom:1px solid #e3ddd3;padding:16px 0;font-size:18px"><strong>${escapeHtml(when)}</strong><br>${guests(r.party_size)}, under ${escapeHtml(r.guest_name)}</p>
<p><a href="${link}" style="display:inline-block;background:#B8431E;color:#fff;text-decoration:none;padding:12px 20px;border-radius:999px">${button}</a></p>
<p style="margin-top:24px;font-size:14px;color:#6b625a">${escapeHtml(address)}${phone ? ` · ${escapeHtml(phone)}` : ""}</p>
</div></body></html>`;
  const text = [
    `Hi ${first}. ${c.headline} ${c.body}`,
    "",
    when,
    `${guests(r.party_size)}, under ${r.guest_name}`,
    "",
    `${button}: ${link}`,
    "",
    loc.name,
    address,
    phone,
  ].join("\n");
  await sendEmail({ to: r.guest_email, subject: `${loc.name}: ${c.subject}`, html, text });
}

/** Daily job: remind tomorrow's guests, then close bookings nobody closed. */
export async function runReservationJobs() {
  const db = createServiceClient();
  const { data: due, error } = await db.rpc("claim_reservation_reminders", { p_limit: 50 });
  if (error) console.error("[reminders]", error.message);
  // One at a time: Resend allows only a few requests per second.
  for (const id of due ?? []) await sendReservationEmail(id, "reminder");
  const { data: closed, error: closeError } = await db.rpc("close_stale_reservations");
  if (closeError) console.error("[reservations] closing stale bookings:", closeError.message);
  // Waitlist entries nobody closed: hidden after 12 hours anyway, tidied here.
  const { error: waitError } = await db.from("waitlist_entries").update({ status: "left", closed_at: new Date().toISOString() })
    .in("status", ["waiting", "notified"]).lt("created_at", new Date(Date.now() - 12 * 3_600_000).toISOString());
  if (waitError) console.error("[waitlist]", waitError.message);
  return { reminders: due?.length ?? 0, reservationsClosed: closed ?? 0 };
}
