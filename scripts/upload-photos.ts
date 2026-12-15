/**
 * Upload the demo dish photos in supabase/photos and attach them to the
 * dishes with the same slug. Dishes that already have a photo are left alone,
 * so it is safe to run again.
 *
 *   npm run seed:photos
 *
 * Sources and licences: supabase/photos/CREDITS.md (all public domain).
 */
import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
const locationId = process.env.NEXT_PUBLIC_LOCATION_ID;
if (!url || !key || !locationId) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY and NEXT_PUBLIC_LOCATION_ID in .env.local first.");
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const DIR = "supabase/photos";

/** Same slug, same file name: running twice never leaves duplicates behind. */
const photoId = (slug: string) =>
  createHash("sha256").update(`demo-photo:${slug}`).digest("hex").replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, "$1-$2-4$3-8$4-$5");

async function main() {
  const slugs = readdirSync(DIR).filter((f) => f.endsWith("-640.webp")).map((f) => f.replace("-640.webp", ""));
  const { data: items, error } = await db.from("menu_items").select("id, slug, image_path").eq("location_id", locationId!).in("slug", slugs);
  if (error) throw error;
  let added = 0;
  for (const item of items) {
    if (item.image_path) continue;
    const id = photoId(item.slug);
    for (const width of [640, 1600]) {
      const { error: upErr } = await db.storage.from("menu-images").upload(`${locationId}/${id}-${width}.webp`, readFileSync(`${DIR}/${item.slug}-${width}.webp`), {
        contentType: "image/webp",
        cacheControl: "31536000",
        upsert: true,
      });
      if (upErr) throw new Error(`${item.slug}: ${upErr.message}`);
    }
    const { error: saveErr } = await db.from("menu_items").update({ image_path: `${locationId}/${id}.webp` }).eq("id", item.id);
    if (saveErr) throw new Error(`${item.slug}: ${saveErr.message}`);
    added++;
  }
  console.log(`${added} photos added, ${items.length - added} dishes already had one. Redeploy, or edit any dish in the admin, to refresh the cached menu.`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
