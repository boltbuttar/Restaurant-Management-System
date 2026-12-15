"use server";
/**
 * Staff reservation and floor actions. Each runs as the signed-in user; the
 * database checks role, state and conflicts.
 */
import { after } from "next/server";
import { z } from "zod";
import { zonedTime } from "@/domain/availability";
import { FRONT_ROLES } from "@/domain/reservation-state";
import { timeToMinutes } from "@/domain/schedule";
import { createClient } from "@/lib/supabase/server";
import { floorPlanSchema, staffReservationSchema, type FloorPlanInput, type StaffReservationInput } from "@/lib/validation/reservation";
import type { ReservationStatus, TableStatus } from "@/types/database";
import { dbError, fail, FORBIDDEN, ok, zodFieldErrors, type ActionResult } from "../action-result";
import { staffForAction } from "../auth";
import { getBookingSettings, getReservation, getTableLinks } from "../queries/reservations";
import { sendReservationEmail } from "../reservations";

const uuid = z.uuid();
const statusSchema = z.enum(["confirmed", "seated", "completed", "cancelled", "no_show"]);
const tableStatusSchema = z.enum(["available", "occupied", "needs_cleaning"]);

const DETAIL: Record<string, string> = {
  no_table: "No single table is free for this party at that time. Pick tables yourself, or try another time.",
  table_taken: "Another booking has that table at that time.",
  bad_table: "One of those tables was removed. Reload and choose again.",
  closed: "This reservation is already seated, finished or cancelled.",
  illegal_transition: "This reservation has already moved on. Reload to see where it is now.",
  table_occupied: "That table is still occupied. Finish the current party, or move this booking to another table.",
  guests_seated: "Guests with a reservation are seated here. Finish their reservation first.",
};
const TABLE_ERRORS = ["no_table", "table_taken", "bad_table"];

function bookingError(e: { code?: string; details?: string | null; message?: string }): ActionResult<never> {
  if (e.details === "table_in_use") {
    return fail(`Can't remove table ${e.message}: it's occupied or has upcoming reservations. Move those first.`);
  }
  const known = DETAIL[e.details ?? ""];
  if (known) return fail(known, TABLE_ERRORS.includes(e.details!) ? { tableIds: known } : undefined);
  return dbError(e);
}

export async function saveReservation(id: string | null, input: StaffReservationInput): Promise<ActionResult<{ id: string }>> {
  const staff = await staffForAction(...FRONT_ROLES);
  if (!staff) return FORBIDDEN;
  if (id !== null && !uuid.safeParse(id).success) return fail("Unknown reservation.");
  const p = staffReservationSchema.safeParse(input);
  if (!p.success) return fail("Please check the highlighted fields.", zodFieldErrors(p.error));
  const d = p.data;
  const { timeZone } = await getBookingSettings(staff.locationId);
  const at = zonedTime(d.date, timeToMinutes(d.time), timeZone);
  const before = id ? await getReservation(staff.locationId, id) : null;

  const { data: saved, error } = await (await createClient()).rpc("staff_save_reservation", {
    p_location: staff.locationId,
    p_id: id,
    p_data: {
      party_size: d.party,
      starts_at: at.toISOString(),
      duration_minutes: d.durationMinutes,
      guest_name: d.name,
      guest_email: d.email || null,
      guest_phone: d.phone,
      notes: d.notes,
      staff_notes: d.staffNotes,
    },
    p_tables: d.tableIds.length ? d.tableIds : null,
  });
  if (error) return bookingError(error);

  if (d.notify && d.email) {
    const moved = before !== null && (Date.parse(before.starts_at) !== at.getTime() || before.party_size !== d.party);
    if (!before) after(() => sendReservationEmail(saved, "confirmed"));
    else if (moved) after(() => sendReservationEmail(saved, "changed"));
  }
  return ok({ id: saved }, id ? "Reservation saved" : "Reservation booked");
}

/** Tables booked during this time, to grey them out in the form. Saving re-checks. */
export async function findBusyTables(input: { date: string; time: string; durationMinutes: number; ignoreId: string | null }): Promise<string[]> {
  const staff = await staffForAction(...FRONT_ROLES);
  const p = staffReservationSchema.pick({ date: true, time: true, durationMinutes: true }).safeParse(input);
  if (!staff || !p.success) return [];
  const { timeZone } = await getBookingSettings(staff.locationId);
  const from = zonedTime(p.data.date, timeToMinutes(p.data.time), timeZone);
  const to = new Date(from.getTime() + p.data.durationMinutes * 60_000);
  const { data, error } = await (await createClient())
    .from("reservations")
    .select("id")
    .eq("location_id", staff.locationId)
    .in("status", ["pending", "confirmed", "seated"])
    .lt("starts_at", to.toISOString())
    .gt("ends_at", from.toISOString());
  if (error) return [];
  const links = await getTableLinks(data.map((r) => r.id).filter((id) => id !== input.ignoreId));
  return [...links.values()].flat();
}

export async function setReservationStatus(id: string, to: ReservationStatus, reason = ""): Promise<ActionResult> {
  const staff = await staffForAction(...FRONT_ROLES);
  if (!staff) return FORBIDDEN;
  if (!uuid.safeParse(id).success || !statusSchema.safeParse(to).success) return fail("Unknown reservation.");
  const before = await getReservation(staff.locationId, id);
  if (!before) return fail("Unknown reservation.");
  const { error } = await (await createClient()).rpc("set_reservation_status", { p_id: id, p_to: to, p_reason: String(reason).slice(0, 200) });
  if (error) return bookingError(error);
  if (before.status === to) return ok(undefined);
  if (before.status === "pending" && to === "confirmed") after(() => sendReservationEmail(id, "confirmed"));
  if (to === "cancelled") after(() => sendReservationEmail(id, before.status === "pending" ? "declined" : "cancelled"));
  return ok(undefined);
}

export async function setTableStatus(id: string, status: TableStatus): Promise<ActionResult> {
  if (!(await staffForAction(...FRONT_ROLES))) return FORBIDDEN;
  if (!uuid.safeParse(id).success || !tableStatusSchema.safeParse(status).success) return fail("Unknown table.");
  const { error } = await (await createClient()).rpc("set_table_status", { p_table: id, p_status: status });
  return error ? bookingError(error) : ok(undefined);
}

export async function saveFloorPlan(input: FloorPlanInput): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  const p = floorPlanSchema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0].message);
  const { error } = await (await createClient()).rpc("save_floor_plan", { p_location: staff.locationId, p_tables: p.data });
  return error ? bookingError(error) : ok(undefined, "Floor plan saved");
}
