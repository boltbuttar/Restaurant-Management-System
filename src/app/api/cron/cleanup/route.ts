/**
 * Housekeeping: cancel abandoned card orders and purge old rate-limit rows.
 * Vercel Cron calls it daily (vercel.json; Hobby allows once a day). README
 * shows how to run it every 15 minutes from Supabase pg_cron instead.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";
import { cleanUpAbandonedOrders } from "@/server/orders";

const digest = (s: string) => createHash("sha256").update(s).digest();

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) return new Response("Unauthorized", { status: 401 });
  const orders = await cleanUpAbandonedOrders();
  await createServiceClient().rpc("rate_limit_cleanup");
  return Response.json(orders);
}
