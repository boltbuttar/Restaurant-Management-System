import "server-only";
import type { z } from "zod";

/** Every Server Action returns this shape; the UI never has to guess. */
export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export const ok = <T>(data: T, message?: string): ActionResult<T> => ({ ok: true, data, message });
export const fail = (error: string, fieldErrors?: Record<string, string>): ActionResult<never> => ({
  ok: false,
  error,
  fieldErrors,
});
export const FORBIDDEN = fail("You don't have permission to do that. Sign in again if your role changed.");

/** Zod error -> first message per field, keyed by dotted path. */
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    out[key] ??= issue.message;
  }
  return out;
}

type PgError = { code?: string; message?: string; details?: string | null };

/**
 * Translate Postgres/PostgREST errors into messages a manager can act on.
 * Raw database text is never shown to the user (it can leak schema details).
 */
export function dbError(error: PgError, context: { unique?: string } = {}): ActionResult<never> {
  switch (error.code) {
    case "23505":
      return fail(context.unique ?? "That already exists.", context.unique ? { slug: context.unique } : undefined);
    case "23503":
      return fail("This is still in use. Move or remove what depends on it first.");
    case "23514":
    case "22P02":
    case "22003":
      return fail("Some values are out of the allowed range. Check the form and try again.");
    case "42501":
      return FORBIDDEN;
    case "PGRST116":
      return fail("Not found. It may have been deleted.");
    default:
      console.error("[db]", error.code, error.message);
      return fail("Something went wrong saving your change. Please try again.");
  }
}
