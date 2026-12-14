"use client";
import { useSyncExternalStore } from "react";
import { isOpenAt, localDateKey, type HoursRow } from "@/domain/hours";
import { formatTime12h, localClock } from "@/domain/schedule";

/**
 * "Open now · until 10:00 PM" computed in the browser, so the page itself
 * can stay static/cached. Renders nothing on the server (no hydration mismatch).
 */
const subscribe = (cb: () => void) => {
  const t = setInterval(cb, 60_000);
  return () => clearInterval(t);
};
const minuteNow = () => Math.floor(Date.now() / 60_000);

export function OpenStatus({ hours, closures, timeZone, className }: { hours: HoursRow[]; closures: string[]; timeZone: string; className?: string }) {
  const minute = useSyncExternalStore(subscribe, minuteNow, () => 0);
  if (minute === 0) return <span className={className} aria-hidden>&nbsp;</span>;
  const now = new Date(minute * 60_000);
  const open = isOpenAt(hours, new Set(closures), now, timeZone);
  const { weekday, minutes } = localClock(now, timeZone);
  const today = hours.filter((h) => h.weekday === weekday);
  let text: string;
  if (open) {
    const row = today.find((h) => minutes >= toMin(h.opensAt)) ?? hours.find((h) => h.weekday === (weekday + 6) % 7);
    text = row ? `Open now · until ${formatTime12h(row.closesAt)}` : "Open now";
  } else {
    const later = closures.includes(localDateKey(now, timeZone)) ? undefined : today.find((h) => toMin(h.opensAt) > minutes);
    text = later ? `Closed · opens ${formatTime12h(later.opensAt)}` : "Closed now";
  }
  return (
    <span className={className}>
      <span aria-hidden className={`mr-2 inline-block size-2 rounded-full ${open ? "bg-ok" : "bg-smoke"}`} />
      {text}
    </span>
  );
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
