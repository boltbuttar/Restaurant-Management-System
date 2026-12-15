import { z } from "zod";
import { SLUG_PATTERN } from "@/domain/slug";
import { dateKey } from "./reservation";

export const postSchema = z.object({
  title: z.string().trim().min(1, "Give the post a title.").max(120),
  slug: z.string().trim().min(1, "Enter a web address.").max(80).regex(SLUG_PATTERN, "Only lowercase letters, numbers and dashes."),
  excerpt: z.string().trim().min(1, "Write a short summary. Search engines show it.").max(300),
  body: z.string().trim().min(1, "Write something.").max(30_000),
  author: z.string().trim().max(80),
  coverPath: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webp|jpg)$/).nullable(),
  coverAlt: z.string().trim().max(200),
  isPublished: z.boolean(),
  /** In the restaurant's time zone. A future moment schedules the post. */
  date: dateKey,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time."),
});
export type PostInput = z.input<typeof postSchema>;

export const testimonialSchema = z.object({
  quote: z.string().trim().min(1, "Enter what the guest said.").max(400),
  author: z.string().trim().min(1, "Enter a name, such as “Grace H.”").max(80),
  source: z.string().trim().max(60),
  isPublished: z.boolean(),
});
export type TestimonialInput = z.input<typeof testimonialSchema>;
