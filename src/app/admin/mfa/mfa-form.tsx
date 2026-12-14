"use client";
/**
 * TOTP MFA with Supabase Auth: enroll (scan QR once) or verify (every sign-in).
 * A successful verify upgrades the session to aal2, which the database's
 * app.can() requires for owner/manager writes.
 */
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button, Field, fieldAria, Input } from "@/components/ui";
import { getBrowserClient } from "@/lib/supabase/browser";
import { safeNextPath } from "@/lib/safe-redirect";

type State =
  | { step: "loading" }
  | { step: "enroll"; factorId: string; qr: string; secret: string }
  | { step: "verify"; factorId: string }
  | { step: "error"; message: string };

export function MfaForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [state, setState] = useState<State>({ step: "loading" });
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = getBrowserClient();
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (cancelled) return;
      if (error) return setState({ step: "error", message: "Couldn't load your security settings. Sign in again." });

      const verified = data.totp.find((f) => f.status === "verified");
      if (verified) return setState({ step: "verify", factorId: verified.id });

      // Clean up half-finished enrollments, then start a fresh one.
      for (const f of data.all.filter((f) => f.factor_type === "totp" && f.status === "unverified")) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const enrolled = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator app" });
      if (cancelled) return;
      if (enrolled.error) return setState({ step: "error", message: "Couldn't start setup. Refresh and try again." });
      setState({
        step: "enroll",
        factorId: enrolled.data.id,
        qr: enrolled.data.totp.qr_code,
        secret: enrolled.data.totp.secret,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state.step !== "enroll" && state.step !== "verify") return;
    const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code from your app");
    setPending(true);
    setError(undefined);
    const { error } = await getBrowserClient().auth.mfa.challengeAndVerify({ factorId: state.factorId, code });
    setPending(false);
    if (error) return setError(error.status === 429 ? "Too many attempts. Wait a minute." : "That code didn't work. Codes change every 30 seconds.");
    router.replace(safeNextPath(params.get("next"), "/admin"));
    router.refresh();
  }

  async function signOut() {
    await getBrowserClient().auth.signOut();
    router.replace("/login");
  }

  if (state.step === "loading") return <p className="text-sm text-smoke">Loading…</p>;
  if (state.step === "error")
    return (
      <div className="space-y-4">
        <p role="alert" className="text-sm text-danger">
          {state.message}
        </p>
        <Button onClick={signOut}>Back to sign in</Button>
      </div>
    );

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      {state.step === "enroll" && (
        <div className="space-y-3">
          <p className="text-sm">1. Scan this QR code with your authenticator app.</p>
          {/* Supabase returns the QR as an SVG data URL; it never leaves this page. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={state.qr} alt="QR code for your authenticator app" width={176} height={176} className="rounded-lg border border-line" />
          <details className="text-sm text-smoke">
            <summary className="cursor-pointer">Can&apos;t scan? Enter this key instead</summary>
            <code className="mt-2 block break-all rounded bg-mist p-2 text-char">{state.secret}</code>
          </details>
          <p className="text-sm">2. Enter the 6-digit code it shows.</p>
        </div>
      )}
      <Field label="Verification code" htmlFor="code" error={error}>
        <Input
          {...fieldAria("code", error)}
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={7}
          className="tabular text-lg tracking-[0.3em]"
          autoFocus
          required
        />
      </Field>
      <Button type="submit" variant="primary" className="w-full" disabled={pending}>
        {pending ? "Checking…" : state.step === "enroll" ? "Turn on two-step verification" : "Verify"}
      </Button>
      <button type="button" onClick={signOut} className="w-full text-center text-sm text-smoke hover:text-char">
        Sign out
      </button>
    </form>
  );
}
