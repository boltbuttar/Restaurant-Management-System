import "server-only";
import { createClient } from "@/lib/supabase/server";

export async function listPosts(locationId: string) {
  const { data, error } = await (await createClient()).from("blog_posts").select("id, title, slug, published_at, updated_at").eq("location_id", locationId).order("created_at", { ascending: false }).limit(500);
  if (error) throw error;
  return data;
}

export async function getPostForEdit(locationId: string, id: string) {
  const { data, error } = await (await createClient()).from("blog_posts").select("*").eq("location_id", locationId).eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function listTestimonials(locationId: string) {
  const { data, error } = await (await createClient()).from("testimonials").select("*").eq("location_id", locationId).order("created_at", { ascending: false }).limit(200);
  if (error) throw error;
  return data;
}
