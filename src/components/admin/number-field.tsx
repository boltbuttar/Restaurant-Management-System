"use client";
import { Field, fieldAria, Input } from "@/components/ui";

/** A short number input with its unit shown inside the box. */
export function NumberField({ id, label, unit, hint, error, value, onChange }: {
  id: string; label: string; unit: string; hint?: string; error?: string; value: string; onChange: (v: string) => void;
}) {
  return (
    <Field label={label} htmlFor={id} error={error} hint={hint}>
      <div className="relative max-w-40">
        <Input {...fieldAria(id, error, Boolean(hint))} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} className="tabular pr-16" />
        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-smoke">{unit}</span>
      </div>
    </Field>
  );
}
