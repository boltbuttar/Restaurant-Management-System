import { menuImageUrl } from "@/lib/images";
import { cn } from "@/components/ui";

/**
 * Menu photo from the two pre-resized variants (no runtime image
 * optimization, so no Vercel image quota). Without a photo, a quiet
 * typographic tile keeps the grid even.
 */
export function MenuImage({
  path,
  alt,
  name,
  sizes,
  priority = false,
  className,
}: {
  path: string | null;
  alt: string | null;
  name: string;
  sizes: string;
  priority?: boolean;
  className?: string;
}) {
  if (!path) {
    return (
      <div aria-hidden className={cn("flex items-center justify-center bg-ash/60", className)}>
        <span className="font-display text-5xl text-char/25">{name.charAt(0)}</span>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- variants are pre-sized; see lib/images.ts
    <img
      src={menuImageUrl(path, 640)}
      srcSet={`${menuImageUrl(path, 640)} 640w, ${menuImageUrl(path, 1600)} 1600w`}
      sizes={sizes}
      alt={alt ?? ""}
      width={640}
      height={480}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      decoding="async"
      className={cn("object-cover", className)}
    />
  );
}
