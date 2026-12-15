"use server";
/** The waitlist: guests join and leave from their phone, staff run it from the floor screen. */
import { after } from "next/server";
import { isOpenAt } from "@/domain/hours";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { estimateWait } from "@/domain/waitlist";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { waitlistSchema, type WaitlistInput } from "@/lib/validation/dine-in";
import type { WaitlistStatus } from "@/types/database";
import { fail, FORBIDDEN, ok, zodFieldErrors, type ActionResult } from "../action-result";
import { staffForAction } from "../auth";
import { getWaitLoad, sendTableReadyEmail } from "../dine-in";
import { newTrackingToken } from "../orders";
import { getPublicMenu } from "../public-menu";
import { getBookingSettings } from "../queries/reservations";
import { clientIp, rateLimit } from "../rate-limit";

async function join(locationId: string, turnTimes: Record<string, number>, d: ReturnType<typeof waitlistSchema.parse>, isOnline: boolean) {
  const quoted = estimateWait(await getWaitLoad(locationId), d.party, new Date(), turnTimes);
  const { token, hashHex } = newTrackingToken();
  const { error } = await createServiceClient().rpc("join_waitlist", {
    p_location: locationId,
    p_data: { guest_name: d.name, guest_phone: d.phone, guest_email: d.email || null, party_size: d.party, quoted_minutes: quoted === null ? null : Math.min(quoted, 600), notes: d.notes, is_online: isOnline },
    p_token_hash: hashHex,
  });
  if (!error) return ok({ token });
  if (error.details === "waitlist_full") return fail("The waitlist is full right now.");
  console.error("[waitlist]", error.code, error.message);
  return fail("We couldn't add you to the waitlist. Please try again.");
}

/** Public. Only while we're open, so nobody waits for a closed restaurant. */
export async function joinWaitlist(input: WaitlistInput): Promise<ActionResult<{ token: string }>> {
  const p = waitlistSchema.safeParse(input);
  if (!p.success) return fail("Please check the highlighted fields.", zodFieldErrors(p.error));
  if (!p.data.phone && !p.data.email) return fail("Please check the highlighted fields.", { phone: "Leave a phone number or an email, so we can reach you." });
  // Generous: guests in the doorway share one address.
  if (!(await rateLimit("waitlist", await clientIp(), 30, 3600))) return fail("Too many requests from this connection. Please ask our team to add you.");
  const menu = await getPublicMenu();
  if (!menu?.location.onlineWaitlist) return fail("Please ask our team to add you to the waitlist.");
  if (!isOpenAt(menu.hours, new Set(menu.closures), new Date(), menu.location.timezone)) return fail("We're closed right now, so there's no waitlist.");
  return join(menu.location.id, menu.location.reservations.turnTimes, p.data, true);
}

export async function leaveWaitlist(token: string): Promise<ActionResult> {
  const { error } = await createServiceClient().rpc("leave_waitlist", { p_token: String(token).slice(0, 64) });
  return error ? fail("That didn't work. Please try again.") : ok(undefined);
}

export async function addToWaitlist(input: WaitlistInput): Promise<ActionResult> {
  const staff = await staffForAction(...FRONT_ROLES);
  if (!staff) return FORBIDDEN;
  const p = waitlistSchema.safeParse(input);
  if (!p.success) return fail("Please check the highlighted fields.", zodFieldErrors(p.error));
  const { rules } = await getBookingSettings(staff.locationId);
  const r = await join(staff.locationId, rules.turnTimes, p.data, false);
  return r.ok ? ok(undefined, `${p.data.name} is on the waitlist`) : r;
}

export async function setWaitlistStatus(id: string, to: WaitlistStatus): Promise<ActionResult> {
  if (!(await staffForAction(...FRONT_ROLES))) return FORBIDDEN;
  if (!/^[0-9a-f-]{36}$/i.test(String(id)) || !["waiting", "notified", "left"].includes(to)) return fail("Unknown party.");
  const { data: changed, error } = await (await createClient()).rpc("set_waitlist_status", { p_id: id, p_to: to });
  if (error) return error.code === "42501" ? FORBIDDEN : fail("That party is no longer on the waitlist.");
  if (changed && to === "notified") after(() => sendTableReadyEmail(id));
  return ok(undefined);
}
