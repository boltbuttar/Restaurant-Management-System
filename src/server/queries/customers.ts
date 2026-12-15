import "server-only";
import { createClient } from "@/lib/supabase/server";

export const CUSTOMERS_PAGE_SIZE = 50;
const like = (s: string) => `%${s.replace(/[\\%_]/g, "\\$&")}%`;

/** Search by name, email ("@") or phone (4+ digits). RLS: not visible to kitchen staff. */
export async function listCustomers(locationId: string, f: { q: string; page: number }) {
  let query = (await createClient())
    .from("customers")
    .select("id, name, email, phone, order_count, last_order_at, marketing_opt_in, created_at", { count: "exact" })
    .eq("location_id", locationId);
  const q = f.q.trim().slice(0, 100);
  const digits = q.replace(/\D/g, "");
  if (q.includes("@")) query = query.ilike("email", like(q));
  else if (digits.length >= 4 && /^[\d\s().+-]+$/.test(q)) query = query.ilike("phone", like(digits));
  else if (q) query = query.ilike("name", like(q));
  const from = (f.page - 1) * CUSTOMERS_PAGE_SIZE;
  const { data, error, count } = await query.order("last_order_at", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }).range(from, from + CUSTOMERS_PAGE_SIZE - 1);
  if (error) throw error;
  return { customers: data, total: count ?? data.length };
}

export async function getCustomer(locationId: string, id: string) {
  const db = await createClient();
  const { data: customer, error } = await db.from("customers").select("*").eq("location_id", locationId).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!customer) return null;
  const [orders, reservations] = await Promise.all([
    db.from("orders").select("id, order_number, status, type, total_cents, refunded_cents, payment_method, payment_status, created_at").eq("customer_id", id).order("created_at", { ascending: false }).limit(1000),
    db.from("reservations").select("id, party_size, starts_at, status, source").eq("customer_id", id).order("starts_at", { ascending: false }).limit(200),
  ]);
  if (orders.error) throw orders.error;
  if (reservations.error) throw reservations.error;
  // Card checkouts nobody finished aren't orders.
  const real = orders.data.filter((o) => !["pending", "failed"].includes(o.payment_status));
  const paid = real.filter((o) => o.status !== "cancelled" && o.payment_status !== "unpaid");
  return { customer, orders: real, reservations: reservations.data, spentCents: paid.reduce((s, o) => s + o.total_cents - o.refunded_cents, 0) };
}
