import "server-only";
import { createHash } from "node:crypto";
import { priceCart, type CartLineInput, type TipChoice } from "@/domain/cart";
import { FRONT_ROLES } from "@/domain/reservation-state";
import type { WaitLoad } from "@/domain/waitlist";
import { publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { createPublicClient } from "@/lib/supabase/public";
import { createServiceClient } from "@/lib/supabase/service";
import type { OrderSource } from "@/lib/validation/dine-in";
import type { OrderStatus, PaymentMethod, PaymentStatus } from "@/types/database";
import { staffForAction } from "./auth";
import { escapeHtml, sendEmail } from "./email";
import { itemIndex, loadMenu } from "./public-menu";
import { getGuestReservation } from "./reservations";

// ------------------------------------------------------------ guest reading
export type VisitOrder = {
  order_number: number;
  status: OrderStatus;
  total_cents: number;
  created_at: string;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod;
  items: { name: string; quantity: number; modifiers: { name: string }[]; notes: string | null; line_total_cents: number }[];
};
export type GuestTable = { label: string; location_id: string; seated: boolean; orders: VisitOrder[] };

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
/** Match app.table_topic() and app.waitlist_broadcast() in SQL. */
export const tableTopic = (qr: string) => `table:${sha(qr)}`;
export const waitTopic = (token: string) => `wait:${sha(token)}`;

export async function getGuestTable(qr: string): Promise<GuestTable | null> {
  if (!/^[0-9a-f]{32}$/.test(qr)) return null;
  const { data, error } = await createPublicClient().rpc("get_table", { p_token: qr });
  if (error) throw error;
  const table = data as unknown as GuestTable | null;
  return table?.location_id === publicEnv().NEXT_PUBLIC_LOCATION_ID ? table : null;
}

export async function getPreorders(manageToken: string): Promise<VisitOrder[]> {
  const { data, error } = await createPublicClient().rpc("get_preorders", { p_token: manageToken });
  if (error) throw error;
  return (data ?? []) as unknown as VisitOrder[];
}

// ------------------------------------------------------- pricing + ordering
export type TablePrice =
  | { ok: true; locationName: string; locationId: string; staffId: string | null; priced: Extract<ReturnType<typeof priceCart>, { ok: true }> }
  | { ok: false; error: string; priced?: ReturnType<typeof priceCart> };

/**
 * Who may order, and what it costs, from fresh database rows. Whether a party
 * is really seated is checked again by place_table_order() under a lock.
 */
export async function priceAtTable(source: OrderSource, lines: CartLineInput[], tip: TipChoice, now = new Date()): Promise<TablePrice> {
  const menu = await loadMenu();
  if (!menu) return { ok: false, error: "The menu isn't available yet." };
  const l = menu.location;
  let staffId: string | null = null;
  let servedAt = now;
  if (source.kind === "visit") {
    const staff = await staffForAction(...FRONT_ROLES);
    if (!staff || staff.locationId !== l.id) return { ok: false, error: "You don't have permission to do that." };
    // Read through RLS: proves the visit belongs to this restaurant.
    const { data } = await (await createClient()).from("reservations").select("id").eq("id", source.id).eq("status", "seated").maybeSingle();
    if (!data) return { ok: false, error: "This party has already left." };
    staffId = staff.userId;
  } else if (source.kind === "table") {
    if (!l.tableOrdering) return { ok: false, error: "Ordering from the table is paused. Please ask your server." };
  } else {
    const r = await getGuestReservation(source.token);
    if (r?.status !== "confirmed") return { ok: false, error: "Food can be added once your reservation is confirmed." };
    servedAt = new Date(r.starts_at); // breakfast items for a breakfast booking
  }
  const priced = priceCart({
    lines, tip, now, pickupAt: servedAt, items: itemIndex(menu),
    timeZone: l.timezone, taxRateBps: l.taxRateBps, serviceChargeBps: l.serviceChargeBps,
  });
  if (!priced.ok) return { ok: false, error: priced.errors[0].message, priced };
  return { ok: true, locationName: l.name, locationId: l.id, staffId, priced };
}

// ----------------------------------------------------------------- waitlist
export type WaitEntry = {
  status: "waiting" | "notified" | "seated" | "left";
  first_name: string;
  party_size: number;
  quoted_minutes: number | null;
  created_at: string;
  ahead: number;
};

export async function getWaitEntry(token: string): Promise<WaitEntry | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const { data, error } = await createPublicClient().rpc("get_waitlist_entry", { p_token: token });
  if (error) throw error;
  return (data as unknown as WaitEntry | null) ?? null;
}

export async function getWaitLoad(locationId: string): Promise<WaitLoad> {
  const { data, error } = await createServiceClient().rpc("get_wait_load", { p_location: locationId });
  if (error) throw error;
  return data as unknown as WaitLoad;
}

/** "Your table is ready", for guests who left an email address. */
export async function sendTableReadyEmail(entryId: string) {
  const db = createServiceClient();
  const { data: w } = await db.from("waitlist_entries").select("guest_name, guest_email, location_id, party_size").eq("id", entryId).single();
  if (!w?.guest_email) return;
  const { data: l } = await db.from("locations").select("name").eq("id", w.location_id).single();
  if (!l) return;
  const first = w.guest_name.split(" ")[0];
  await sendEmail({
    to: w.guest_email,
    subject: `${l.name}: your table is ready`,
    html: `<!doctype html><html><body style="margin:0;background:#F5F1EA;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1A1714">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
<p style="font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#B8431E;margin:0">${escapeHtml(l.name)}</p>
<h1 style="font-family:Georgia,serif;font-weight:400;font-size:30px;margin:8px 0 12px">Your table is ready.</h1>
<p>${escapeHtml(first)}, please come to the host stand. We'll hold your table for a few minutes.</p></div></body></html>`,
    text: `${first}, your table at ${l.name} is ready. Please come to the host stand. We'll hold it for a few minutes.`,
  });
}
