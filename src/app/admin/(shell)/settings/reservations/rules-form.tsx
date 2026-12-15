"use client";
import { NumberField } from "@/components/admin/number-field";
import { Card, Field, SaveBar, Select, Switch } from "@/components/ui";
import { useForm } from "@/components/ui/use-form";
import type { ReservationRulesInput } from "@/lib/validation/settings";
import { saveReservationRules } from "@/server/actions/settings";

export function RulesForm({ initial }: { initial: ReservationRulesInput }) {
  const f = useForm(initial, saveReservationRules);
  const number = (key: Exclude<keyof ReservationRulesInput, "enabled" | "onlineWaitlist" | "slotMinutes">, label: string, unit: string, hint?: string) => (
    <NumberField id={key} label={label} unit={unit} hint={hint} error={f.errors[key]} value={String(f.v[key])} onChange={(x) => f.set({ [key]: x })} />
  );
  return (
    <form id="rules-form" onSubmit={f.onSubmit} noValidate className="space-y-6">
      <SaveBar visible={f.dirty} saving={f.saving} form="rules-form" onDiscard={f.discard} />
      <Card title="Online booking">
        <div className="space-y-4">
          <Switch checked={f.v.enabled} onChange={(x) => f.set({ enabled: x })} label="Take reservations on the website" />
          <br />
          <Switch checked={f.v.onlineWaitlist} onChange={(x) => f.set({ onlineWaitlist: x })} label="Let guests join the waitlist from their phone" />
        </div>
      </Card>
      <Card title="When guests can book">
        <div className="grid gap-5 sm:grid-cols-2">
          {number("leadMinutes", "Shortest notice", "min", "60 means at least an hour ahead.")}
          {number("horizonDays", "Book ahead", "days")}
          <Field label="Times every" htmlFor="slotMinutes">
            <Select id="slotMinutes" value={String(f.v.slotMinutes)} onChange={(e) => f.set({ slotMinutes: e.target.value })}>
              {[15, 30, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}
            </Select>
          </Field>
          {number("lastSeatingMinutes", "Last seating", "min", "Before closing time.")}
        </div>
      </Card>
      <Card title="Capacity">
        <div className="grid gap-5 sm:grid-cols-2">
          {number("autoConfirmMaxParty", "Confirm automatically up to", "guests", "Larger parties wait for your approval.")}
          {number("maxCoversPerSlot", "Most arrivals at one time", "guests", "Keeps the kitchen from getting swamped. 0 means no limit.")}
        </div>
      </Card>
      <Card title="How long a party keeps the table">
        <div className="grid gap-5 sm:grid-cols-3">
          {number("turn2", "1–2 guests", "min")}
          {number("turn4", "3–4 guests", "min")}
          {number("turn6", "5 or more", "min")}
        </div>
      </Card>
    </form>
  );
}
