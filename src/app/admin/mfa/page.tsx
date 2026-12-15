import type { Metadata } from "next";
import { BrandName } from "@/components/site/brand-name";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getStaff } from "@/server/auth";
import { MfaForm } from "./mfa-form";

export const metadata: Metadata = { title: "Two-step verification", robots: { index: false, follow: false } };

/** Outside the admin shell on purpose: the shell redirects here, so it can't wrap this page. */
export default function MfaPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bone px-4 py-12">
      <div className="w-full max-w-md">
        <BrandName />
        <h1 className="mt-6 text-xl font-semibold">Two-step verification</h1>
        <p className="mt-1 text-sm text-smoke">
          Owners and managers protect the restaurant&apos;s menu, money and staff with an authenticator app (Google
          Authenticator, 1Password, Authy…).
        </p>
        <div className="mt-6 rounded-xl border border-ash bg-paper p-6">
          <Suspense fallback={<p className="text-sm text-smoke">Loading…</p>}>
            <Gate />
          </Suspense>
        </div>
      </div>
    </main>
  );
}

async function Gate() {
  const staff = await getStaff();
  if (!staff) redirect("/login?error=no-access");
  if (!staff.mfaRequired || staff.aal === "aal2") redirect("/admin");
  return <MfaForm />;
}
