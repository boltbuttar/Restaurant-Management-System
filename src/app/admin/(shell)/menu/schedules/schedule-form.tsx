"use client";
import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { Button, Card, Field, fieldAria, Input, SaveBar, Select, Switch, cn } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import { formatCents } from "@/domain/money";
import { describeWindow } from "@/domain/schedule";
import type { ScheduleInput } from "@/lib/validation/menu";
import { deleteSchedule, saveSchedule } from "@/server/actions/menu";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
type Item = { id: string; name: string; priceCents: number; category: string };

export function ScheduleForm({ id, initial, items }: { id: string | null; initial: ScheduleInput; items: Item[] }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [saved, setSaved] = useState(initial);
  const [v, setV] = useState(initial);
  const save = useAction(saveSchedule);
  const remove = useAction(deleteSchedule);
  const e = save.fieldErrors;
  const dirty = useMemo(() => JSON.stringify(v) !== JSON.stringify(saved), [v, saved]);
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const unpriced = items.filter((i) => !v.prices.some((p) => p.itemId === i.id));

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    const res = await save.run(id, v);
    if (res.ok) {
      setSaved(v);
      if (!id) router.replace(`/admin/menu/schedules/${res.data.id}`);
    }
  }

  const validTimes = /^\d\d:\d\d$/.test(v.startTime) && /^\d\d:\d\d$/.test(v.endTime) && v.weekdays.length > 0;

  return (
    <form id="schedule-form" onSubmit={onSubmit} noValidate className="space-y-6">
      <SaveBar visible={dirty || !id} saving={save.pending} form="schedule-form" saveLabel={id ? "Save" : "Create schedule"} onDiscard={() => (id ? setV(saved) : router.push("/admin/menu/schedules"))} />

      <Card>
        <div className="space-y-5">
          <Field label="Name" htmlFor="name" error={e.name} hint="Shown to guests, e.g. “Happy Hour”.">
            <Input {...fieldAria("name", e.name, true)} value={v.name} maxLength={80} onChange={(ev) => setV((s) => ({ ...s, name: ev.target.value }))} />
          </Field>
          <fieldset>
            <legend className="text-sm font-medium">Days</legend>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {DAYS.map((d, i) => {
                const on = v.weekdays.includes(i);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setV((s) => ({ ...s, weekdays: on ? s.weekdays.filter((x) => x !== i) : [...s.weekdays, i].sort() }))}
                    className={cn("h-9 w-12 rounded-lg border text-sm font-medium", on ? "border-char bg-char text-paper" : "border-line bg-paper hover:bg-mist")}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
            {e.weekdays && <p role="alert" className="mt-1 text-sm text-danger">{e.weekdays}</p>}
          </fieldset>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Starts" htmlFor="start" error={e.startTime}>
              <Input {...fieldAria("start", e.startTime)} type="time" value={v.startTime} onChange={(ev) => setV((s) => ({ ...s, startTime: ev.target.value }))} className="w-36" />
            </Field>
            <Field label="Ends" htmlFor="end" error={e.endTime}>
              <Input {...fieldAria("end", e.endTime)} type="time" value={v.endTime} onChange={(ev) => setV((s) => ({ ...s, endTime: ev.target.value }))} className="w-36" />
            </Field>
          </div>
          {validTimes && (
            <p className="text-sm text-smoke">
              {describeWindow({ weekdays: v.weekdays, start: v.startTime, end: v.endTime })}
              {v.endTime <= v.startTime && " (ends after midnight)"}
            </p>
          )}
          <Switch checked={v.isActive} onChange={(x) => setV((s) => ({ ...s, isActive: x }))} label={v.isActive ? "Active" : "Paused"} />
        </div>
      </Card>

      <Card title="Special prices">
        {e.prices && <p role="alert" className="mb-3 text-sm text-danger">{e.prices}</p>}
        {v.prices.length > 0 && (
          <table className="mb-4 w-full text-sm">
            <thead className="text-left text-xs text-smoke uppercase">
              <tr>
                <th scope="col" className="pb-2 font-medium">Item</th>
                <th scope="col" className="pb-2 text-right font-medium">Regular</th>
                <th scope="col" className="pb-2 pl-3 font-medium">Special</th>
                <th scope="col"><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {v.prices.map((p, i) => {
                const item = itemById.get(p.itemId);
                const err = e[`prices.${i}.price`];
                return (
                  <tr key={p.itemId} className="border-t border-line">
                    <td className="py-2">{item?.name ?? "Deleted item"}</td>
                    <td className="tabular py-2 text-right text-smoke">{item ? formatCents(item.priceCents) : "–"}</td>
                    <td className="py-2 pl-3">
                      <div className="relative w-28">
                        <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-smoke">$</span>
                        <Input
                          aria-label={`Special price for ${item?.name ?? "item"}`}
                          aria-invalid={err ? true : undefined}
                          inputMode="decimal"
                          value={p.price}
                          onChange={(ev) => setV((s) => ({ ...s, prices: s.prices.map((x, j) => (j === i ? { ...x, price: ev.target.value } : x)) }))}
                          className="tabular h-9 pl-7"
                        />
                      </div>
                      {err && <p role="alert" className="mt-1 text-xs text-danger">{err}</p>}
                    </td>
                    <td className="py-2 text-right">
                      <Button size="sm" variant="ghost" aria-label={`Remove ${item?.name ?? "item"}`} onClick={() => setV((s) => ({ ...s, prices: s.prices.filter((_, j) => j !== i) }))}>
                        <Trash2 className="size-4" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <Select
          aria-label="Add an item"
          value=""
          onChange={(ev) => {
            const item = itemById.get(ev.target.value);
            if (item) setV((s) => ({ ...s, prices: [...s.prices, { itemId: item.id, price: (item.priceCents / 100).toFixed(2) }] }));
          }}
        >
          <option value="">Add an item…</option>
          {unpriced.map((i) => (
            <option key={i.id} value={i.id}>
              {i.category} – {i.name} ({formatCents(i.priceCents)})
            </option>
          ))}
        </Select>
        <p className="mt-2 text-xs text-smoke">A special price is never higher than the regular price: if it is, guests pay the regular price.</p>
      </Card>

      {id && (
        <Button
          variant="danger"
          disabled={remove.pending}
          onClick={async () => {
            const yes = await confirm({ title: `Delete “${saved.name}”?`, body: "Prices return to normal right away.", confirmLabel: "Delete schedule", destructive: true });
            if (yes && (await remove.run(id)).ok) router.replace("/admin/menu/schedules");
          }}
        >
          Delete schedule
        </Button>
      )}
    </form>
  );
}
