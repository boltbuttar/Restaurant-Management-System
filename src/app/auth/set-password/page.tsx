import type { Metadata } from "next";
import { BrandName } from "@/components/site/brand-name";
import { SetPasswordForm } from "./set-password-form";

export const metadata: Metadata = { title: "Set your password", robots: { index: false, follow: false } };

export default function SetPasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bone px-4 py-12">
      <div className="w-full max-w-sm">
        <BrandName />
        <h1 className="mt-6 text-xl font-semibold">Choose a password</h1>
        <p className="mt-1 text-sm text-smoke">At least 12 characters, with letters and a number.</p>
        <div className="mt-6 rounded-xl border border-ash bg-paper p-6">
          <SetPasswordForm />
        </div>
      </div>
    </main>
  );
}
