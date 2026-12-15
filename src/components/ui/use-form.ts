"use client";
import { useState, type FormEvent } from "react";
import { useAction } from "./use-action";

type Result = { ok: true; data: unknown; message?: string } | { ok: false; error: string; fieldErrors?: Record<string, string> };

/**
 * State for a settings-style form: current values, unsaved-changes flag,
 * field errors, save and discard. Pair it with <SaveBar>.
 */
export function useForm<T extends object>(initial: T, save: (values: T) => Promise<Result>) {
  const [saved, setSaved] = useState(initial);
  const [v, setV] = useState(initial);
  const { run, pending, fieldErrors, setFieldErrors } = useAction(save);

  return {
    v,
    errors: fieldErrors,
    saving: pending,
    dirty: JSON.stringify(v) !== JSON.stringify(saved),
    set: (patch: Partial<T>) => setV((s) => ({ ...s, ...patch })),
    discard: () => {
      setV(saved);
      setFieldErrors({});
    },
    onSubmit: async (e: FormEvent) => {
      e.preventDefault();
      if ((await run(v)).ok) setSaved(v);
    },
  };
}
