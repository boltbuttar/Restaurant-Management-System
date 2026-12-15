"use client";
import { NumberField } from "@/components/admin/number-field";
import { Card, Field, SaveBar, Select, Switch } from "@/components/ui";
import { useForm } from "@/components/ui/use-form";
import type { OrderingInput } from "@/lib/validation/settings";
import { saveOrdering } from "@/server/actions/settings";

export function OrderingForm({ initial }: { initial: OrderingInput }) {
  const f = useForm(initial, saveOrdering);
  const number = (key: "taxRate" | "serviceCharge" | "pickupLeadMinutes" | "pickupHorizonHours" | "lateOrderMinutes", label: string, unit: string, hint: string) => (
    <NumberField id={key} label={label} unit={unit} hint={hint} error={f.errors[key]} value={String(f.v[key])} onChange={(x) => f.set({ [key]: x })} />
  );
  return (
    <form id="ordering-form" onSubmit={f.onSubmit} noValidate className="space-y-6">
      <SaveBar visible={f.dirty} saving={f.saving} form="ordering-form" onDiscard={f.discard} />
      <Card title="Tax and charges">
        <div className="grid gap-5 sm:grid-cols-2">
          {number("taxRate", "Sales tax", "%", "Your combined state, county and city rate. Items marked tax-exempt are left out. Check the rate with your accountant.")}
          {number("serviceCharge", "Service charge", "%", "Added to every order and taxed. Use 0 for none. Some states require you to announce it.")}
        </div>
      </Card>
      <Card title="Ordering">
        <div className="space-y-4">
          <Switch checked={f.v.onlineOrdering} onChange={(x) => f.set({ onlineOrdering: x })} label="Take pickup orders on the website" />
          <br />
          <Switch checked={f.v.tableOrdering} onChange={(x) => f.set({ tableOrdering: x })} label="Let guests order from the QR code on their table" />
        </div>
      </Card>
      <Card title="Pickup times and kitchen">
        <div className="grid gap-5 sm:grid-cols-2">
          {number("pickupLeadMinutes", "Time to prepare", "min", "The earliest pickup after ordering.")}
          <Field label="Pickup times every" htmlFor="slotIntervalMinutes">
            <Select id="slotIntervalMinutes" value={String(f.v.slotIntervalMinutes)} onChange={(e) => f.set({ slotIntervalMinutes: e.target.value })}>
              {[5, 10, 15, 20, 30].map((m) => <option key={m} value={m}>{m} minutes</option>)}
            </Select>
          </Field>
          {number("pickupHorizonHours", "Order ahead", "hours", "How far ahead guests can schedule a pickup. 72 at most.")}
          {number("lateOrderMinutes", "Late after", "min", "Kitchen tickets turn red after this long.")}
        </div>
      </Card>
    </form>
  );
}
