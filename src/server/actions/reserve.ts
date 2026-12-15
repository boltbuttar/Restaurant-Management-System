"use server";
/**
 * Public reservation actions. The browser only sends choices; opening hours,
 * notice, capacity and approval are decided here, and the database assigns
 * the table under a lock.
 */
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { tableChoices, type Slot, type TableChoice } from "@/domain/availability";
import { localDateKey } from "@/domain/hours";
import { createServiceClient } from "@/lib/supabase/service";
import { availabilitySchema, bookingSchema, changeSchema, floorSchema, type BookingInput, type ChangeInput } from "@/lib/validation/reservation";
import { fail, ok, zodFieldErrors, type ActionResult } from "../action-result";
import { getPublicMenu, loadMenu } from "../public-menu";
import { clientIp, rateLimit } from "../rate-limit";
import { getGuestReservation, loadSlots, manageToken, sendReservationEmail, tokenHash } from "../reservations";

const OFF = "Online reservations are paused right now. Please call us.";
const TAKEN = "That time was just taken. Please pick another.";
const TABLE_TAKEN = "That table was just taken. Please choose another one.";
const NOT_FOUND = "We can't find this reservation.";
const DETAIL: Record<string, string> = {
  no_table: TAKEN,
  table_taken: TAKEN,
  slot_full: TAKEN,
  closed: "This reservation can't be changed online any more. Please call us.",
  not_found: NOT_FOUND,
};

/** `at` marks an error the guest fixes by choosing another time. */
const taken = () => fail(TAKEN, { at: TAKEN });

function bookingError(e: { code?: string; details?: string | null; message?: string }): ActionResult<never> {
  const known = DETAIL[e.details ?? ""];
  if (known) return known === TAKEN ? taken() : fail(known);
  console.error("[reserve]", e.code, e.message);
  return fail("We couldn't save your reservation. Please try again, or call us.");
}

export type Availability = { slots: Slot[]; maxParty: number };

export async function getAvailability(input: { date: string; party: number; token?: string }): Promise<ActionResult<Availability>> {
  const p = availabilitySchema.safeParse(input);
  if (!p.success) return fail("Choose a date and party size.");
  if (!(await rateLimit("availability", await clientIp(), 300, 600))) return fail("Too many requests. Please wait a minute.");
  try {
    const menu = await getPublicMenu();
    if (!menu?.location.reservations.enabled) return fail(OFF);
    // When changing a booking, its own table doesn't count as taken.
    const own = p.data.token ? await getGuestReservation(p.data.token) : null;
    const { slots, maxParty } = await loadSlots(menu, { party: p.data.party, dateKey: p.data.date, ignoreId: own?.id });
    return ok({ slots, maxParty });
  } catch (e) {
    console.error("[reserve] availability:", (e as Error).message);
    return fail("We can't load times right now. Please try again, or call us.");
  }
}

/** The floor at one time, so the guest can choose a table. Booking re-checks the choice. */
export async function getFloorChoices(input: { at: string; party: number }): Promise<ActionResult<TableChoice[]>> {
  const p = floorSchema.safeParse(input);
  if (!p.success) return fail("Choose a time first.");
  if (!(await rateLimit("availability", await clientIp(), 300, 600))) return fail("Too many requests. Please wait a minute.");
  try {
    const menu = await getPublicMenu();
    if (!menu?.location.reservations.enabled) return fail(OFF);
    const at = new Date(p.data.at);
    const { load } = await loadSlots(menu, { party: p.data.party, dateKey: localDateKey(at, menu.location.timezone) });
    return ok(load ? tableChoices(load, p.data.party, at, menu.location.reservations.turnTimes) : []);
  } catch (e) {
    console.error("[reserve] floor:", (e as Error).message);
    return fail("We can't load the floor plan right now. You can still book, and we'll choose a table for you.");
  }
}

export async function createReservation(input: BookingInput): Promise<ActionResult<{ token: string }>> {
  const p = bookingSchema.safeParse(input);
  if (!p.success) return fail("Please check the highlighted fields.", zodFieldErrors(p.error));
  const d = p.data;
  // Per connection, and per email so nobody's inbox can be flooded.
  const allowed =
    (await rateLimit("reserve", await clientIp(), 6, 3600)) && (await rateLimit("reserve-email", d.email.toLowerCase(), 6, 86_400));
  if (!allowed) return fail("That's a lot of reservations at once. Please call us and we'll help.");

  const menu = await loadMenu();
  if (!menu?.location.reservations.enabled) return fail(OFF);
  const { reservations: rules, timezone, id: location } = menu.location;
  const at = new Date(d.at);
  const { slots } = await loadSlots(menu, { party: d.party, dateKey: localDateKey(at, timezone), graceMinutes: 5 });
  if (!slots.some((s) => s.available && s.at === at.toISOString())) return taken();

  const id = randomUUID();
  const token = manageToken(id);
  const pending = d.party > rules.autoConfirmMaxParty;
  const { error } = await createServiceClient().rpc("book_reservation", {
    p_location: location,
    p_id: id,
    p_data: {
      party_size: d.party,
      starts_at: at.toISOString(),
      status: pending ? "pending" : "confirmed",
      guest_name: d.name,
      guest_email: d.email,
      guest_phone: d.phone,
      notes: d.notes,
    },
    p_token_hash: tokenHash(token),
    p_max_covers: rules.maxCoversPerSlot,
    p_table: d.tableId,
  });
  // The time is still fine, only this table isn't.
  if (d.tableId && (error?.details === "table_taken" || error?.details === "bad_table")) return fail(TABLE_TAKEN, { table: TABLE_TAKEN });
  if (error) return bookingError(error);
  after(() => sendReservationEmail(id, pending ? "requested" : "confirmed"));
  return ok({ token });
}

export async function changeReservation(token: string, input: ChangeInput): Promise<ActionResult> {
  const p = changeSchema.safeParse(input);
  if (!p.success) return fail("Please check the highlighted fields.", zodFieldErrors(p.error));
  if (!(await rateLimit("reserve-change", await clientIp(), 20, 3600))) return fail("Too many changes. Please call us.");
  const current = await getGuestReservation(String(token));
  if (!current) return fail(NOT_FOUND);
  const menu = await loadMenu();
  if (!menu?.location.reservations.enabled) return fail(OFF);
  const { reservations: rules, timezone } = menu.location;

  const d = p.data;
  const at = new Date(d.at);
  const moved = at.getTime() !== Date.parse(current.starts_at) || d.party !== current.party_size;
  if (moved) {
    const { slots } = await loadSlots(menu, { party: d.party, dateKey: localDateKey(at, timezone), ignoreId: current.id, graceMinutes: 5 });
    if (!slots.some((s) => s.available && s.at === at.toISOString())) return taken();
  }
  // An approved large party that only edits its note stays approved.
  const status = !moved ? current.status : d.party > rules.autoConfirmMaxParty ? "pending" : "confirmed";
  const { data: id, error } = await createServiceClient().rpc("guest_change_reservation", {
    p_token: token,
    p_party: d.party,
    p_starts: at.toISOString(),
    p_notes: d.notes,
    p_status: status,
    p_max_covers: moved ? rules.maxCoversPerSlot : 0, // pacing only matters when the booking moves
  });
  if (error) return bookingError(error);
  if (moved) after(() => sendReservationEmail(id, status === "pending" ? "requested" : "changed"));
  return ok(undefined);
}

export async function cancelReservation(token: string): Promise<ActionResult> {
  if (!(await rateLimit("reserve-change", await clientIp(), 20, 3600))) return fail("Too many changes. Please call us.");
  const { data: id, error } = await createServiceClient().rpc("guest_cancel_reservation", { p_token: String(token).slice(0, 64) });
  if (error) return bookingError(error);
  if (id) after(() => sendReservationEmail(id, "cancelled"));
  return ok(undefined);
}
