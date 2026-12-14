import "server-only";
import { headers } from "next/headers";
import { createServiceClient } from "@/lib/supabase/service";

/** Client IP as reported by Vercel's proxy (first hop of x-forwarded-for). */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

/**
 * Fixed-window rate limit backed by Postgres (public.rate_limit_hit).
 * Returns true when the call is allowed. Fails OPEN on infrastructure
 * errors (logged) so a database hiccup can't lock staff out; the limits
 * guard against abuse, not correctness.
 */
export async function rateLimit(bucket: string, subject: string, limit: number, windowSeconds: number) {
  try {
    const { data, error } = await createServiceClient().rpc("rate_limit_hit", {
      p_key: `${bucket}:${subject}`,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error) throw error;
    return data === true;
  } catch (e) {
    console.error("[rate-limit] failing open", bucket, (e as Error).message);
    return true;
  }
}
