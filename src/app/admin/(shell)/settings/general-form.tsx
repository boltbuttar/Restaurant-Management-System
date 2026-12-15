"use client";
import type { ComponentProps } from "react";
import { Card, Field, fieldAria, Input, SaveBar, Select, Textarea } from "@/components/ui";
import { useForm } from "@/components/ui/use-form";
import { US_TIME_ZONES, type GeneralInput } from "@/lib/validation/settings";
import { saveGeneral } from "@/server/actions/settings";

export function GeneralForm({ initial }: { initial: GeneralInput }) {
  const f = useForm(initial, saveGeneral);
  const text = (key: Exclude<keyof GeneralInput, "priceRange">, label: string, o: ComponentProps<"input"> & { hint?: string } = {}) => {
    const { hint, className, ...rest } = o;
    return (
      <Field label={label} htmlFor={key} error={f.errors[key]} hint={hint} className={className}>
        <Input {...fieldAria(key, f.errors[key], Boolean(hint))} value={f.v[key]} onChange={(e) => f.set({ [key]: e.target.value })} {...rest} />
      </Field>
    );
  };
  return (
    <form id="general-form" onSubmit={f.onSubmit} noValidate className="space-y-6">
      <SaveBar visible={f.dirty} saving={f.saving} form="general-form" onDiscard={f.discard} />
      <Card title="Contact">
        <div className="grid gap-5 sm:grid-cols-2">
          {text("name", "Restaurant name", { className: "sm:col-span-2" })}
          {text("phone", "Phone", { type: "tel" })}
          {text("email", "Email", { type: "email", hint: "Shown on the Contact page." })}
        </div>
      </Card>
      <Card title="Address">
        <div className="grid gap-5 sm:grid-cols-6">
          {text("addressLine1", "Street", { className: "sm:col-span-4" })}
          {text("addressLine2", "Suite (optional)", { className: "sm:col-span-2" })}
          {text("city", "City", { className: "sm:col-span-3" })}
          {text("region", "State", { className: "sm:col-span-1", maxLength: 2 })}
          {text("postalCode", "ZIP", { className: "sm:col-span-2", inputMode: "numeric" })}
          {text("latitude", "Latitude (optional)", { className: "sm:col-span-3", inputMode: "decimal", hint: "In Google Maps, right-click your restaurant to copy both." })}
          {text("longitude", "Longitude (optional)", { className: "sm:col-span-3", inputMode: "text" })}
          <Field label="Time zone" htmlFor="timeZone" error={f.errors.timeZone} hint="Opening hours, pickup times and reports use this." className="sm:col-span-6">
            <Select {...fieldAria("timeZone", f.errors.timeZone, true)} value={f.v.timeZone} onChange={(e) => f.set({ timeZone: e.target.value })}>
              {!US_TIME_ZONES.some(([z]) => z === f.v.timeZone) && <option value={f.v.timeZone}>{f.v.timeZone}</option>}
              {US_TIME_ZONES.map(([z, label]) => <option key={z} value={z}>{label}</option>)}
            </Select>
          </Field>
        </div>
      </Card>
      <Card title="Website text">
        <div className="space-y-5">
          {text("headline", "Home page headline", { maxLength: 80 })}
          {text("intro", "Sentence under the headline", { maxLength: 240 })}
          <Field label="About page" htmlFor="about" error={f.errors.about} hint="Your story. Leave an empty line between paragraphs; ## starts a heading.">
            <Textarea {...fieldAria("about", f.errors.about, true)} value={f.v.about} maxLength={5000} rows={8} onChange={(e) => f.set({ about: e.target.value })} />
          </Field>
        </div>
      </Card>
      <Card title="Search and social">
        <div className="grid gap-5 sm:grid-cols-2">
          {text("cuisines", "Cuisine", { hint: "Up to five, separated by commas." })}
          <Field label="Price range" htmlFor="priceRange">
            <Select id="priceRange" value={f.v.priceRange} onChange={(e) => f.set({ priceRange: e.target.value as GeneralInput["priceRange"] })}>
              {["$", "$$", "$$$", "$$$$"].map((p) => <option key={p}>{p}</option>)}
            </Select>
          </Field>
          {text("googleUrl", "Google Business Profile link", { type: "url", className: "sm:col-span-2" })}
          {text("instagramUrl", "Instagram link", { type: "url" })}
          {text("facebookUrl", "Facebook link", { type: "url" })}
        </div>
      </Card>
    </form>
  );
}
