"use client";
/**
 * Sign-in talks to Supabase Auth directly from the browser. That way Supabase's
 * own per-IP rate limits and lockouts see the real client IP (going through a
 * Server Action would make every login look like it came from one server).
 */
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Field, Input } from "@/components/ui";
import { getBrowserClient } from "@/lib/supabase/browser";
import { safeNextPath } from "@/lib/safe-redirect";

const MESSAGES: Record<string, string> = {
  "no-access": "This account doesn't have staff access, or it was deactivated.",
  "link-expired": "That link is invalid or has expired. Request a new one.",
};

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<"signin" | "reset">("signin");
  const [error, setError] = useState<string | null>(MESSAGES[params.get("error") ?? ""] ?? null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const email = String(form.get("email") ?? "").trim();
    const supabase = getBrowserClient();
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/auth/confirm?next=/auth/set-password`,
        });
        // Same message either way: don't reveal which emails have accounts.
        if (error && error.status === 429) setError("Too many requests. Wait a minute and try again.");
        else setNotice("If that email belongs to a staff account, a reset link is on its way.");
        return;
      }

      const { error } = await supabase.auth.signInWithPassword({
        email,
        password: String(form.get("password") ?? ""),
      });
      if (error) {
        setError(error.status === 429 ? "Too many attempts. Wait a minute and try again." : "Email or password is incorrect.");
        return;
      }
      formEl.reset(); // Next keeps this page mounted but hidden; don't leave the password in it
      // Owners/managers must complete MFA before the admin will let them in.
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      const next = safeNextPath(params.get("next"), "/admin");
      router.replace(aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2" ? `/admin/mfa?next=${encodeURIComponent(next)}` : next);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg bg-ok/10 px-3 py-2 text-sm text-ok">
          {notice}
        </p>
      )}
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus />
      </Field>
      {mode === "signin" && (
        <Field label="Password" htmlFor="password">
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </Field>
      )}
      <Button type="submit" variant="primary" className="w-full" disabled={pending}>
        {pending ? "Please wait…" : mode === "signin" ? "Sign in" : "Send reset link"}
      </Button>
      <button
        type="button"
        className="w-full text-center text-sm text-smoke underline-offset-4 hover:text-char hover:underline"
        onClick={() => {
          setMode(mode === "signin" ? "reset" : "signin");
          setError(null);
          setNotice(null);
        }}
      >
        {mode === "signin" ? "Forgot your password?" : "Back to sign in"}
      </button>
    </form>
  );
}
