/**
 * Housekeeping: cancel abandoned card orders, email tomorrow's reservation
 * reminders, close forgotten bookings and purge old rate-limit rows. Safe to
 * run often: each reminder is claimed once, and only in daytime.
 * Vercel Cron calls it daily (vercel.json; Hobby allows once a day). README
 * shows how to run it every 15 minutes from Supabase pg_cron instead.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";
import { cleanUpAbandonedOrders } from "@/server/orders";
import { runReservationJobs } from "@/server/reservations";

const digest = (s: string) => createHash("sha256").update(s).digest();

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) return new Response("Unauthorized", { status: 401 });
  const orders = await cleanUpAbandonedOrders();
  const reservations = await runReservationJobs();
  await createServiceClient().rpc("rate_limit_cleanup");
  return Response.json({ ...orders, ...reservations });
}
