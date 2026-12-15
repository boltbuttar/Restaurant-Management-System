import "server-only";
import { addDays, readReservationRules, zonedTime } from "@/domain/availability";
import { localDateKey } from "@/domain/hours";
import type { FloorTable } from "@/domain/reservation-state";
import { createClient } from "@/lib/supabase/server";

export async function getBookingSettings(locationId: string) {
  const { data, error } = await (await createClient()).from("locations").select("name, timezone, settings").eq("id", locationId).single();
  if (error) throw error;
  return { name: data.name, timeZone: data.timezone, rules: readReservationRules(data.settings) };
}

/** Reservations starting on `from` (local date) and the following days. */
export async function listReservations(locationId: string, from: string, days: number, timeZone: string) {
  const { data, error } = await (await createClient())
    .from("reservations")
    .select("id, party_size, starts_at, ends_at, status, source, guest_name, guest_phone, notes, staff_notes, table_requested")
    .eq("location_id", locationId)
    .gte("starts_at", zonedTime(from, 0, timeZone).toISOString())
    .lt("starts_at", zonedTime(addDays(from, days), 0, timeZone).toISOString())
    .order("starts_at")
    .limit(1000);
  if (error) throw error;
  return data.map((r) => ({ ...r, day: localDateKey(new Date(r.starts_at), timeZone) }));
}
export type ReservationRow = Awaited<ReturnType<typeof listReservations>>[number];

/** reservation id -> table ids */
export async function getTableLinks(ids: string[]) {
  const links = new Map<string, string[]>();
  if (!ids.length) return links;
  const { data, error } = await (await createClient()).from("reservation_tables").select("reservation_id, table_id").in("reservation_id", ids);
  if (error) throw error;
  for (const l of data) links.set(l.reservation_id, [...(links.get(l.reservation_id) ?? []), l.table_id]);
  return links;
}

/** Requests waiting for approval, whatever the date. */
export async function listPending(locationId: string) {
  const { data, error } = await (await createClient())
    .from("reservations")
    .select("id, party_size, starts_at, guest_name")
    .eq("location_id", locationId)
    .eq("status", "pending")
    .order("starts_at")
    .limit(50);
  if (error) throw error;
  return data;
}

export async function getReservation(locationId: string, id: string) {
  const { data, error } = await (await createClient()).from("reservations").select("*").eq("location_id", locationId).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const links = await getTableLinks([id]);
  return { ...data, tableIds: links.get(id) ?? [] };
}

/** Active tables, plus removed ones when asked (old bookings still name them). */
export async function getTables(locationId: string, includeRemoved = false) {
  let query = (await createClient()).from("dining_tables").select("*").eq("location_id", locationId);
  if (!includeRemoved) query = query.eq("is_active", true);
  const { data, error } = await query;
  if (error) throw error;
  return data.sort((a, b) => a.area.localeCompare(b.area) || a.label.localeCompare(b.label, "en", { numeric: true }));
}
export type TableRow = Awaited<ReturnType<typeof getTables>>[number];

export async function getFloor(locationId: string): Promise<FloorTable[]> {
  const { data, error } = await (await createClient()).rpc("get_floor", { p_location: locationId });
  if (error) throw error;
  return (data ?? []) as unknown as FloorTable[];
}

/** Parties waiting right now. Entries older than 12 hours were forgotten. */
export async function getWaitlist(locationId: string) {
  const { data, error } = await (await createClient())
    .from("waitlist_entries")
    .select("id, guest_name, guest_phone, guest_email, party_size, quoted_minutes, notes, status, is_online, notified_at, created_at")
    .eq("location_id", locationId)
    .in("status", ["waiting", "notified"])
    .gt("created_at", new Date(Date.now() - 12 * 3_600_000).toISOString())
    .order("created_at");
  if (error) throw error;
  return data;
}
export type WaitlistRow = Awaited<ReturnType<typeof getWaitlist>>[number];

/** A visit's orders with their items, oldest first. Unpaid card orders aren't real yet. */
export async function getVisitOrders(visitId: string) {
  const db = await createClient();
  const { data: rows, error } = await db.from("orders").select("*").eq("reservation_id", visitId).order("created_at");
  if (error) throw error;
  const orders = rows.filter((o) => o.payment_method === "counter" || !["pending", "failed"].includes(o.payment_status));
  if (!orders.length) return [];
  const { data: items, error: itemError } = await db.from("order_items").select("*").in("order_id", orders.map((o) => o.id)).order("sort");
  if (itemError) throw itemError;
  return orders.map((o) => ({ ...o, items: items.filter((i) => i.order_id === o.id) }));
}
export type VisitOrderRow = Awaited<ReturnType<typeof getVisitOrders>>[number];
