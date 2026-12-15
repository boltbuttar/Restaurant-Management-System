import "server-only";
import { createHash, createHmac } from "node:crypto";
import { addDays, availableSlots, formatDay, guests, maxOnlineParty, zonedTime, type FloorLoad, type Slot } from "@/domain/availability";
import { formatClock, localDateKey } from "@/domain/hours";
import { publicEnv } from "@/lib/env";
import { createPublicClient } from "@/lib/supabase/public";
import { createServiceClient } from "@/lib/supabase/service";
import type { ReservationStatus } from "@/types/database";
import { escapeHtml, sendNotification } from "./email";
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
  /** "4, Main room": only when the guest chose the table. */
  table: string | null;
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
): Promise<{ slots: Slot[]; maxParty: number; load: FloorLoad | null }> {
  const { timezone: timeZone, reservations: rules, id } = menu.location;
  const today = localDateKey(now, timeZone);
  // Never query for dates we wouldn't offer anyway.
  if (q.dateKey < today || q.dateKey > addDays(today, rules.horizonDays)) return { slots: [], maxParty: 0, load: null };
  const { data, error } = await createServiceClient().rpc("get_booking_load", {
    p_location: id,
    p_from: zonedTime(q.dateKey, 0, timeZone).toISOString(),
    // Bookings late in the evening run past midnight.
    p_to: new Date(zonedTime(addDays(q.dateKey, 1), 0, timeZone).getTime() + 8 * 3_600_000).toISOString(),
    p_ignore: q.ignoreId ?? null,
  });
  if (error) throw error;
  const load = data as unknown as FloorLoad;
  const slots = availableSlots(
    { hours: menu.hours, closures: new Set(menu.closures), timeZone, now, load, party: q.party, dateKey: q.dateKey, graceMinutes: q.graceMinutes },
    rules,
  );
  return { slots, maxParty: maxOnlineParty(load), load };
}

// -------------------------------------------------------------------- emails
export type ReservationEmail = "requested" | "confirmed" | "changed" | "cancelled" | "declined" | "reminder";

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
    .select("timezone")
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

  const at = new Date(r.starts_at);
  const when = `${formatDay(at, loc.timezone)} at ${formatClock(at, loc.timezone)}`;
  const party = guests(r.party_size);
  await sendNotification({
    locationId: r.location_id,
    kind: `reservation_${kind}`,
    to: r.guest_email,
    values: { first_name: r.guest_name.split(" ")[0], date_time: when, guests: party },
    button: { label: gone ? "Book another time" : "Change or cancel", url: link },
    details: {
      html: `<p style="border-top:1px solid #bfb19d;border-bottom:1px solid #bfb19d;padding:16px 0;font-size:18px"><strong>${escapeHtml(when)}</strong><br>${party}, under ${escapeHtml(r.guest_name)}</p>`,
      text: `${when}\n${party}, under ${r.guest_name}`,
    },
  });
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
