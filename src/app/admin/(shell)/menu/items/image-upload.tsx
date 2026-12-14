"use client";
/**
 * Menu image uploader. Resizes in the browser to 640px and 1600px variants
 * (WebP, or JPEG where the browser can't encode WebP, e.g. older Safari),
 * then uploads both straight to Supabase Storage with the user's session.
 * Storage RLS only allows owner/manager to write to their location's folder.
 *
 * Why client-side: no server CPU, no Vercel image-optimization quota, and the
 * full-size original (often 5-10 MB from a phone) never gets uploaded.
 */
import { ImagePlus, Trash2 } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import { MENU_IMAGE_BUCKET, menuImageUrl } from "@/lib/images";
import { getBrowserClient } from "@/lib/supabase/browser";

const MAX_INPUT_BYTES = 15 * 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/avif";

async function resize(file: File, maxWidth: number, type: "image/webp" | "image/jpeg"): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.82));
  if (!blob) throw new Error("encode failed");
  return blob;
}

export function ImageUpload({
  locationId,
  value,
  onChange,
  alt,
}: {
  locationId: string;
  value: string | null;
  onChange: (path: string | null) => void;
  alt: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(undefined);
    if (file.size > MAX_INPUT_BYTES) return setError("That file is over 15 MB. Choose a smaller photo.");
    setBusy(true);
    try {
      // Probe WebP support with a tiny encode; fall back to JPEG.
      const probe = await resize(file, 16, "image/webp");
      const type = probe.type === "image/webp" ? "image/webp" : "image/jpeg";
      const ext = type === "image/webp" ? "webp" : "jpg";
      const id = crypto.randomUUID();
      const [small, large] = await Promise.all([resize(file, 640, type), resize(file, 1600, type)]);
      const storage = getBrowserClient().storage.from(MENU_IMAGE_BUCKET);
      for (const [blob, w] of [[small, 640], [large, 1600]] as const) {
        const { error } = await storage.upload(`${locationId}/${id}-${w}.${ext}`, blob, {
          contentType: type,
          cacheControl: "31536000", // immutable: every upload gets a new id
          upsert: false,
        });
        if (error) throw error;
      }
      onChange(`${locationId}/${id}.${ext}`);
    } catch (e) {
      console.error(e);
      setError("Upload failed. Try a JPEG or PNG under 15 MB.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="space-y-2">
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-dashed border-ash bg-mist">
        {value ? (
          <Image src={menuImageUrl(value, 1600)} alt={alt} fill unoptimized sizes="400px" className="object-cover" />
        ) : (
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy}
            className="flex size-full flex-col items-center justify-center gap-2 text-sm text-smoke hover:text-char"
          >
            <ImagePlus className="size-6" aria-hidden />
            {busy ? "Uploading…" : "Add a photo"}
          </button>
        )}
      </div>
      <input ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => onFile(e.target.files?.[0])} />
      {value && (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => input.current?.click()} disabled={busy}>
            {busy ? "Uploading…" : "Replace"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onChange(null)} disabled={busy}>
            <Trash2 className="size-4" aria-hidden /> Remove
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <p className="text-xs text-smoke">Landscape 4:3 looks best. Resized to WebP in your browser before upload.</p>
    </div>
  );
}
