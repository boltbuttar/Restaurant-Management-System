import "server-only";
import { createClient } from "@/lib/supabase/server";
import { ACTIVE_STATUSES } from "@/domain/order-state";
import type { KitchenOrder } from "@/domain/kitchen";
import { readOrdering } from "../public-menu";

/** Location settings the operations screens need. */
export async function getOpsSettings(locationId: string) {
  const { data, error } = await (await createClient()).from("locations").select("name, timezone, settings").eq("id", locationId).single();
  if (error) throw error;
  const s = (data.settings ?? {}) as Record<string, unknown>;
  const late = typeof s.lateOrderMinutes === "number" ? Math.min(120, Math.max(5, s.lateOrderMinutes)) : 15;
  return { name: data.name, timeZone: data.timezone, leadMinutes: readOrdering(s).leadMinutes, lateMinutes: late };
}

export async function getKitchenOrders(locationId: string): Promise<KitchenOrder[]> {
  const { data, error } = await (await createClient()).rpc("get_kitchen_orders", { p_location: locationId });
  if (error) throw error;
  return (data ?? []) as unknown as KitchenOrder[];
}

export type OrderView = "active" | "done" | "cancelled" | "all";
export const ORDERS_PAGE_SIZE = 50;

export async function listOrders(locationId: string, f: { view: OrderView; q: string; page: number }) {
  let query = (await createClient())
    .from("orders")
    .select("id, order_number, business_date, type, status, customer_name, pickup_at, total_cents, payment_method, payment_status, created_at, table_label, is_held", { count: "exact" })
    .eq("location_id", locationId);
  if (f.view === "active") query = query.in("status", ACTIVE_STATUSES).or("payment_method.eq.counter,payment_status.eq.paid");
  if (f.view === "done") query = query.in("status", ["picked_up", "served"]);
  if (f.view === "cancelled") query = query.eq("status", "cancelled");
  const q = f.q.trim().slice(0, 100);
  if (/^#?\d{1,6}$/.test(q)) query = query.eq("order_number", Number(q.replace("#", "")));
  else if (q) query = query.ilike("customer_name", `%${q.replace(/[\\%_]/g, "\\$&")}%`);
  const from = (f.page - 1) * ORDERS_PAGE_SIZE;
  const { data, error, count } = await query.order("created_at", { ascending: false }).range(from, from + ORDERS_PAGE_SIZE - 1);
  if (error) throw error;
  return { orders: data, total: count ?? data.length };
}

export async function getOrderDetail(locationId: string, id: string) {
  const db = await createClient();
  const { data: order, error } = await db.from("orders").select("*").eq("id", id).eq("location_id", locationId).maybeSingle();
  if (error) throw error;
  if (!order) return null;
  const [items, events, staff] = await Promise.all([
    db.from("order_items").select("*").eq("order_id", id).order("sort"),
    db.from("order_status_events").select("*").eq("order_id", id).order("id"),
    // RLS: managers see every name, other roles only their own.
    db.from("staff_profiles").select("user_id, display_name").eq("location_id", locationId),
  ]);
  for (const r of [items, events, staff]) if (r.error) throw r.error;
  return { order, items: items.data!, events: events.data!, staffNames: new Map(staff.data!.map((s) => [s.user_id, s.display_name])) };
}
