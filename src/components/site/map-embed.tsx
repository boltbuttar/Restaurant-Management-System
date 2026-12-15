"use client";
import { MapPin } from "lucide-react";
import { useState } from "react";

/**
 * Google map, loaded only when a guest asks for it: the page stays fast and
 * Google sees nothing until then. The Maps Embed API is free, but needs a key
 * (NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY). Without one this is a link to Google Maps.
 */
export function MapEmbed({ query, directionsUrl }: { query: string; directionsUrl: string }) {
  const [open, setOpen] = useState(false);
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY;
  const box = "flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 rounded-3xl bg-ash/60 text-lg font-medium hover:bg-ash";
  if (!key) {
    return <a href={directionsUrl} target="_blank" rel="noopener noreferrer" className={box}><MapPin className="size-8 text-ember" aria-hidden />Open in Google Maps</a>;
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={box}>
        <MapPin className="size-8 text-ember" aria-hidden />Show the map
        <span className="text-sm font-normal">Loads Google Maps</span>
      </button>
    );
  }
  return (
    <iframe
      title="Map to the restaurant"
      src={`https://www.google.com/maps/embed/v1/place?${new URLSearchParams({ key, q: query })}`}
      referrerPolicy="strict-origin-when-cross-origin"
      allowFullScreen
      className="aspect-[4/3] w-full rounded-3xl border-0"
    />
  );
}
