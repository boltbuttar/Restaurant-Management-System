/**
 * Menu image URLs. Images are pre-resized at upload into two variants
 * (640px and 1600px), so no runtime image transformation is needed:
 * this avoids Vercel Hobby's image-optimization quota and Supabase's
 * paid image transforms.
 *
 *   image_path "loc/img.webp"  ->  ".../menu-images/loc/img-640.webp"
 */
export const IMAGE_WIDTHS = [640, 1600] as const;
export const MENU_IMAGE_BUCKET = "menu-images";

export function imageVariantPath(imagePath: string, width: number): string {
  const size = width <= 640 ? 640 : 1600;
  return imagePath.replace(/\.(webp|jpg)$/, `-${size}.$1`);
}

export function menuImageUrl(imagePath: string, width: number): string {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return `${base}/storage/v1/object/public/${MENU_IMAGE_BUCKET}/${imageVariantPath(imagePath, width)}`;
}
