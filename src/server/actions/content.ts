"use server";
/** Blog posts and testimonials (owner and manager; RLS is the final guard). */
import { updateTag } from "next/cache";
import { z } from "zod";
import { zonedTime } from "@/domain/availability";
import { timeToMinutes } from "@/domain/schedule";
import { createClient } from "@/lib/supabase/server";
import { postSchema, testimonialSchema, type PostInput, type TestimonialInput } from "@/lib/validation/content";
import { dbError, fail, FORBIDDEN, ok, zodFieldErrors, type ActionResult } from "../action-result";
import { staffForAction } from "../auth";

const uuid = z.uuid();
const FIX = "Please fix the highlighted fields.";

export async function savePost(id: string | null, input: PostInput): Promise<ActionResult<{ id: string }>> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (id !== null && !uuid.safeParse(id).success) return fail("Unknown post.");
  const p = postSchema.safeParse(input);
  if (!p.success) return fail(FIX, zodFieldErrors(p.error));
  const v = p.data;
  if (v.coverPath && !v.coverPath.startsWith(`${staff.locationId}/`)) return fail("Upload the photo again.");
  const db = await createClient();
  const { data: l, error: e1 } = await db.from("locations").select("timezone").eq("id", staff.locationId).single();
  if (e1) return dbError(e1);
  const row = {
    title: v.title, slug: v.slug, excerpt: v.excerpt, body: v.body, author: v.author || null,
    cover_path: v.coverPath, cover_alt: v.coverAlt || null,
    published_at: v.isPublished ? zonedTime(v.date, timeToMinutes(v.time), l.timezone).toISOString() : null,
  };
  const { data, error } = id
    ? await db.from("blog_posts").update(row).eq("id", id).eq("location_id", staff.locationId).select("id").single()
    : await db.from("blog_posts").insert({ ...row, location_id: staff.locationId }).select("id").single();
  if (error) return error.code === "23505" ? fail(FIX, { slug: "Another post already uses this address." }) : dbError(error);
  updateTag("content");
  return ok({ id: data.id }, v.isPublished ? "Post saved" : "Draft saved");
}

export async function deletePost(id: string): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (!uuid.safeParse(id).success) return fail("Unknown post.");
  const { error } = await (await createClient()).from("blog_posts").delete().eq("id", id).eq("location_id", staff.locationId);
  if (error) return dbError(error);
  updateTag("content");
  return ok(undefined, "Post deleted");
}

export async function saveTestimonial(id: string | null, input: TestimonialInput): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (id !== null && !uuid.safeParse(id).success) return fail("Unknown testimonial.");
  const p = testimonialSchema.safeParse(input);
  if (!p.success) return fail(FIX, zodFieldErrors(p.error));
  const row = { quote: p.data.quote, author: p.data.author, source: p.data.source || null, is_published: p.data.isPublished };
  const db = await createClient();
  const { error } = id
    ? await db.from("testimonials").update(row).eq("id", id).eq("location_id", staff.locationId).select("id").single()
    : await db.from("testimonials").insert({ ...row, location_id: staff.locationId });
  if (error) return dbError(error);
  updateTag("content");
  return ok(undefined, "Testimonial saved");
}

export async function deleteTestimonial(id: string): Promise<ActionResult> {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return FORBIDDEN;
  if (!uuid.safeParse(id).success) return fail("Unknown testimonial.");
  const { error } = await (await createClient()).from("testimonials").delete().eq("id", id).eq("location_id", staff.locationId);
  if (error) return dbError(error);
  updateTag("content");
  return ok(undefined, "Testimonial deleted");
}
