"use client";
/**
 * Party size + date + live time slots, used to book and to change a booking.
 * Closed days are worked out in the browser from opening hours; free times
 * come from the server and refresh every 30 seconds.
 */
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/components/ui";
import { useMinute } from "@/components/ui/use-minute";
import { addDays, guests, seatingTimes, type ReservationRules, type Slot } from "@/domain/availability";
import { formatClock, localDateKey, type HoursRow } from "@/domain/hours";
import { localClock } from "@/domain/schedule";
import { getAvailability } from "@/server/actions/reserve";

export type BookingConfig = { hours: HoursRow[]; closures: string[]; timeZone: string; rules: ReservationRules; phone: string | null };
export type Choice = { party: number; date: string | null; at: string | null };

const dayLabel = (key: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o }).format(new Date(`${key}T12:00:00Z`));

export function SlotPicker({
  config,
  value,
  onChange,
  token,
  error,
}: {
  config: BookingConfig;
  value: Choice;
  onChange: (c: Choice) => void;
  /** Manage link token when changing an existing booking. */
  token?: string;
  error?: string;
}) {
  const { hours, closures, timeZone, rules } = config;
  const minute = useMinute();
  const [result, setResult] = useState<{ key: string; slots: Slot[]; maxParty: number; error: string | null } | null>(null);

  const days = useMemo(() => {
    if (minute === 0) return null;
    const now = new Date(minute * 60_000);
    const today = localDateKey(now, timeZone);
    const o = { hours, closures: new Set(closures), timeZone };
    const earliest = now.getTime() + rules.leadMinutes * 60_000;
    const opens = (d: string) => seatingTimes(o, rules, d).some((t) => t.getTime() >= earliest);
    const week = Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((d) => ({ date: d, open: opens(d) }));
    return { today, last: addDays(today, rules.horizonDays), week, first: week.find((d) => d.open)?.date ?? today };
  }, [minute, hours, closures, timeZone, rules]);

  const date = value.date ?? days?.first ?? null;
  const key = `${date}:${value.party}`;
  const { party } = value;

  useEffect(() => {
    if (!date) return;
    let stale = false;
    const load = async () => {
      const r = await getAvailability({ date, party, token }).catch(() => null);
      if (stale) return;
      const k = `${date}:${party}`;
      if (r?.ok) setResult({ key: k, ...r.data, error: null });
      // Keep showing the last good times if a background refresh fails.
      else setResult((old) => (old?.key === k && !old.error ? old : { key: k, slots: [], maxParty: 0, error: r?.error ?? "We can't load times right now. Check your connection." }));
    };
    const first = setTimeout(load, 200);
    const again = setInterval(() => document.visibilityState === "visible" && load(), 30_000);
    return () => {
      stale = true;
      clearTimeout(first);
      clearInterval(again);
    };
  }, [date, party, token]);

  const current = result?.key === key ? result : null;
  const gone = value.at !== null && current !== null && !current.error && !current.slots.some((s) => s.at === value.at && s.available);
  const lunch = current?.slots.filter((s) => localClock(new Date(s.at), timeZone).minutes < 16 * 60) ?? [];
  const dinner = current?.slots.filter((s) => localClock(new Date(s.at), timeZone).minutes >= 16 * 60) ?? [];
  const call = config.phone ? <a href={`tel:${config.phone}`} className="text-ember underline underline-offset-4">call us</a> : "call us";
  // Before the first answer we don't know the largest table yet.
  const largest = Math.max(result?.maxParty || 10, party);

  return (
    <div className="space-y-8">
      <div>
        <label htmlFor="party" className="font-display text-2xl">Guests</label>
        <select
          id="party"
          className="mt-3 block h-12 w-full max-w-60 rounded-xl border border-ash bg-paper px-4"
          value={party}
          onChange={(e) => onChange({ ...value, date, party: Number(e.target.value), at: null })}
        >
          {Array.from({ length: largest }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>{guests(n)}</option>
          ))}
        </select>
        <p className="mt-2 text-sm text-smoke">Bigger group? Please {call}.</p>
      </div>

      <fieldset>
        <legend className="font-display text-2xl">Day</legend>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          {(days?.week ?? Array.from({ length: 7 }, (_, i) => ({ date: String(i), open: false }))).map((d) => (
            <Pill key={d.date} name="day" checked={d.date === date} disabled={!d.open} onChange={() => onChange({ ...value, date: d.date, at: null })} className="h-16 w-16 flex-col justify-center px-0 text-sm">
              {days ? (
                <>
                  <span>{d.date === days.today ? "Today" : dayLabel(d.date, { weekday: "short" })}</span>
                  <span className="tabular text-lg leading-tight font-medium">{dayLabel(d.date, { day: "numeric" })}</span>
                  {!d.open && <span className="sr-only">(no times)</span>}
                </>
              ) : null}
            </Pill>
          ))}
          <label className="text-sm text-smoke">
            Another day
            <input
              type="date"
              className="mt-1 block h-12 rounded-xl border border-ash bg-paper px-4 text-base text-char"
              min={days?.today}
              max={days?.last}
              value={date ?? ""}
              onChange={(e) => e.target.value && onChange({ ...value, date: e.target.value, at: null })}
            />
          </label>
        </div>
      </fieldset>

      <fieldset aria-describedby="slot-status">
        <legend className="font-display text-2xl">Time{date && <span className="ml-3 font-sans text-base text-smoke">{dayLabel(date, { weekday: "long", month: "long", day: "numeric" })}</span>}</legend>
        <div id="slot-status" role="status">
          {!current ? (
            <p className="mt-3 text-smoke">Checking free tables…</p>
          ) : current.error ? (
            <p className="mt-3 text-danger">{current.error}</p>
          ) : current.slots.length === 0 ? (
            <p className="mt-3 text-smoke">We&apos;re not seating guests then. Please pick another day.</p>
          ) : !current.slots.some((s) => s.available) ? (
            <p className="mt-3 text-smoke">Fully booked for {guests(party)}. Try another day, or {call}.</p>
          ) : null}
        </div>
        {[{ name: "Before 4 PM", slots: lunch }, { name: "From 4 PM", slots: dinner }].map((g) =>
          g.slots.some((s) => s.available) ? (
            <div key={g.name} className="mt-4">
              <p className="text-sm text-smoke">{g.name}</p>
              <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
                {g.slots.map((s) => (
                  <Pill key={s.at} name="slot" checked={s.available && s.at === value.at} disabled={!s.available} onChange={() => onChange({ party, date, at: s.at })} className="tabular h-11 justify-center">
                    <span className={s.available ? undefined : "line-through"}>{formatClock(new Date(s.at), timeZone)}</span>
                    {!s.available && <span className="sr-only">(full)</span>}
                  </Pill>
                ))}
              </div>
            </div>
          ) : null,
        )}
        {(error || gone) && <p role="alert" className="mt-3 text-sm text-danger">{error ?? "That time was just taken. Please pick another."}</p>}
      </fieldset>
    </div>
  );
}

function Pill({ name, checked, disabled, onChange, className, children }: { name: string; checked: boolean; disabled?: boolean; onChange: () => void; className?: string; children: React.ReactNode }) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center rounded-xl border has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ember",
        checked ? "border-char bg-char text-cream" : disabled ? "cursor-not-allowed border-transparent bg-ash/40 text-smoke" : "border-ash bg-paper hover:border-char",
        className,
      )}
    >
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} className="sr-only" />
      {children}
    </label>
  );
}
