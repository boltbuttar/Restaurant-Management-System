import "server-only";
import { localDateKey } from "@/domain/hours";
import type { Report } from "@/domain/report";
import { createClient } from "@/lib/supabase/server";

/** Owner and manager only; the database function checks it too. */
export async function getReport(locationId: string, from: string, to: string): Promise<Report> {
  const { data, error } = await (await createClient()).rpc("get_report", { p_location: locationId, p_from: from, p_to: to });
  if (error) throw error;
  return data as unknown as Report;
}

export async function getToday(locationId: string) {
  const { data, error } = await (await createClient()).from("locations").select("timezone").eq("id", locationId).single();
  if (error) throw error;
  return { timeZone: data.timezone, today: localDateKey(new Date(), data.timezone) };
}

const PAGE = 1000; // Supabase returns at most this many rows per request
const MAX_ROWS = 50_000;

/** Paid orders for accounting. No contact details: those don't belong in a spreadsheet. */
export async function* exportOrders(locationId: string, from: string, to: string) {
  const db = await createClient();
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
    const { data, error } = await db
      .from("orders")
      .select("business_date, order_number, type, table_label, payment_method, payment_status, subtotal_cents, discount_cents, service_charge_cents, tax_cents, tip_cents, total_cents, refunded_cents")
      .eq("location_id", locationId)
      .gte("business_date", from)
      .lte("business_date", to)
      .in("payment_status", ["paid", "partially_refunded", "refunded"])
      .neq("status", "cancelled")
      .order("business_date")
      .order("order_number")
      .range(offset, offset + PAGE - 1);
    if (error) throw error;
    yield data;
    if (data.length < PAGE) return;
  }
  throw new Error("too many rows");
}
