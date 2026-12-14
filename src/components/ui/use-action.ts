"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";

type Result<T> = { ok: true; data: T; message?: string } | { ok: false; error: string; fieldErrors?: Record<string, string> };

/**
 * Run a Server Action with pending state, field errors and toasts.
 *   const { run, pending, fieldErrors } = useAction(saveItem)
 */
export function useAction<A extends unknown[], T>(action: (...args: A) => Promise<Result<T>>) {
  const [pending, startTransition] = useTransition();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function run(...args: A): Promise<Result<T>> {
    return new Promise((resolve) => {
      startTransition(async () => {
        let result: Result<T>;
        try {
          result = await action(...args);
        } catch {
          result = { ok: false, error: "Network error. Check your connection and try again." };
        }
        if (result.ok) {
          setFieldErrors({});
          if (result.message) toast.success(result.message);
        } else {
          setFieldErrors(result.fieldErrors ?? {});
          toast.error(result.error);
        }
        resolve(result);
      });
    });
  }

  return { run, pending, fieldErrors, setFieldErrors };
}
