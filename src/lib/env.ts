/**
 * Environment variables, validated once. Public values are inlined by Next
 * at build time, so they're read with literal `process.env.NEXT_PUBLIC_*`
 * expressions (dynamic access would not be inlined).
 */
import { z } from "zod";

const publicSchema = z.object({
  NEXT_PUBLIC_SITE_URL: z.url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  /** The single restaurant this deployment serves (multi-location ready). */
  NEXT_PUBLIC_LOCATION_ID: z.uuid(),
});

export function publicEnv() {
  const parsed = publicSchema.safeParse({
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_LOCATION_ID: process.env.NEXT_PUBLIC_LOCATION_ID,
  });
  if (!parsed.success) {
    throw new Error(
      `Missing or invalid public environment variables (see .env.example): ${parsed.error.issues
        .map((i) => i.path.join("."))
        .join(", ")}`,
    );
  }
  return parsed.data;
}

/** True when Supabase is configured; lets pages render a setup notice instead of crashing. */
export function isSupabaseConfigured() {
  return publicSchema.safeParse({
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_LOCATION_ID: process.env.NEXT_PUBLIC_LOCATION_ID,
  }).success;
}
