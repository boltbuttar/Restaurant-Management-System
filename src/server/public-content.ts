import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { isSupabaseConfigured, publicEnv } from "@/lib/env";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * Published blog posts and testimonials, read as an anonymous visitor: row-level
 * security hides drafts and posts scheduled for later. Cached under "content";
 * the hourly refresh is also what makes a scheduled post appear.
 */
export async function getPublicPosts() {
  "use cache";
  cacheTag("content");
  cacheLife("hours");
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await createPublicClient().from("blog_posts")
    .select("id, slug, title, excerpt, body, author, cover_path, cover_alt, published_at, updated_at")
    .eq("location_id", publicEnv().NEXT_PUBLIC_LOCATION_ID)
    .order("published_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return data.filter((p) => p.published_at !== null).map((p) => ({ ...p, published_at: p.published_at! }));
}
export type PublicPost = Awaited<ReturnType<typeof getPublicPosts>>[number];

export async function getTestimonials() {
  "use cache";
  cacheTag("content");
  cacheLife("hours");
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await createPublicClient().from("testimonials")
    .select("id, quote, author, source")
    .eq("location_id", publicEnv().NEXT_PUBLIC_LOCATION_ID)
    .eq("is_published", true)
    .order("sort")
    .order("created_at", { ascending: false })
    .limit(6);
  if (error) throw error;
  return data;
}
