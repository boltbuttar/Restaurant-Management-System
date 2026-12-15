"use client";
import { Plus, X } from "lucide-react";
import { Button, Card, Input, SaveBar } from "@/components/ui";
import { useForm } from "@/components/ui/use-form";
import { timeToMinutes } from "@/domain/schedule";
import type { HoursInput } from "@/lib/validation/settings";
import { saveHours } from "@/server/actions/settings";

const DAYS = [[1, "Monday"], [2, "Tuesday"], [3, "Wednesday"], [4, "Thursday"], [5, "Friday"], [6, "Saturday"], [0, "Sunday"]] as const;

/** Weekly hours; a day can have several rows (lunch and dinner). */
export function HoursForm({ initial }: { initial: { rows: HoursInput } }) {
  const f = useForm(initial, (v: { rows: HoursInput }) => saveHours(v.rows));
  const { rows } = f.v;
  const edit = (i: number, patch: Partial<HoursInput[number]>) => f.set({ rows: rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

  return (
    <form id="hours-form" onSubmit={f.onSubmit} noValidate>
      <SaveBar visible={f.dirty} saving={f.saving} form="hours-form" onDiscard={f.discard} />
      <Card title="Opening hours">
        <ul className="divide-y divide-line">
          {DAYS.map(([weekday, day]) => {
            const mine = rows.map((r, i) => ({ ...r, i })).filter((r) => r.weekday === weekday);
            return (
              <li key={weekday} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                <span className="flex-1 pt-2 text-sm font-medium sm:w-28 sm:flex-none">{day}</span>
                <div className="order-last w-full min-w-0 space-y-2 sm:order-none sm:w-auto sm:flex-1">
                  {mine.length === 0 && <p className="pt-2 text-sm text-smoke">Closed</p>}
                  {mine.map((r, n) => {
                    const error = f.errors[r.i] ?? f.errors[`${r.i}.opensAt`] ?? f.errors[`${r.i}.closesAt`];
                    const late = r.opensAt && r.closesAt && timeToMinutes(r.closesAt) < timeToMinutes(r.opensAt);
                    return (
                      <div key={r.i}>
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <Input type="time" aria-label={`${day}, opens${n ? ` (${n + 1})` : ""}`} aria-invalid={error ? true : undefined} value={r.opensAt} onChange={(e) => edit(r.i, { opensAt: e.target.value })} className="w-27! px-1.5! sm:w-32! sm:px-3!" />
                          <span className="text-smoke">to</span>
                          <Input type="time" aria-label={`${day}, closes${n ? ` (${n + 1})` : ""}`} aria-invalid={error ? true : undefined} value={r.closesAt} onChange={(e) => edit(r.i, { closesAt: e.target.value })} className="w-27! px-1.5! sm:w-32! sm:px-3!" />
                          <Button variant="ghost" size="sm" aria-label={`Remove these hours on ${day}`} onClick={() => f.set({ rows: rows.filter((_, j) => j !== r.i) })}><X className="size-4" aria-hidden /></Button>
                          {late && <span className="text-smoke">after midnight</span>}
                        </div>
                        {error && <p role="alert" className="mt-1 text-sm text-danger">{error}</p>}
                      </div>
                    );
                  })}
                </div>
                {mine.length < 3 && (
                  <Button variant="ghost" size="sm" className="mt-1" aria-label={`Add hours on ${day}`}
                    onClick={() => f.set({ rows: [...rows, { weekday, opensAt: mine.length ? "17:00" : "11:00", closesAt: "22:00" }] })}>
                    <Plus className="size-4" aria-hidden /> Add hours
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </form>
  );
}
