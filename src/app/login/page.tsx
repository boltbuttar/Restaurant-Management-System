import type { Metadata } from "next";
import { Shade } from "@/components/shade";
import { BrandName } from "@/components/site/brand-name";
import { Suspense } from "react";
import { isSupabaseConfigured } from "@/lib/env";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Staff sign in", robots: { index: false, follow: false } };

export default function LoginPage() {
  return (
    <main className="relative isolate flex min-h-screen items-center justify-center overflow-hidden bg-bone px-4 py-12">
      <Shade className="-top-24 left-[30%] -z-10 w-[52rem]" />
      <div className="w-full max-w-sm">
        <BrandName />
        <h1 className="mt-6 font-display text-2xl">Staff sign in</h1>
        <p className="mt-1 text-sm text-smoke">Accounts are created by invitation from the owner.</p>
        <div className="mt-6 bg-paper p-6 shadow-paper">
          {isSupabaseConfigured() ? (
            <Suspense>
              <LoginForm />
            </Suspense>
          ) : (
            <p role="alert" className="text-sm text-warn">
              Supabase isn&apos;t configured yet. Copy <code>.env.example</code> to <code>.env.local</code> and fill in
              your project&apos;s URL and keys (see README).
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
