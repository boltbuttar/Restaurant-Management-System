import type { Metadata } from "next";
import { Suspense } from "react";
import { Toaster } from "sonner";
import { PageSkeleton } from "@/components/admin/page-skeleton";
import { Shade } from "@/components/shade";
import { ConfirmProvider } from "@/components/ui/confirm";
import { requireStaff } from "@/server/auth";
import { getPublicMenu } from "@/server/public-menu";
import { AdminNav } from "./admin-nav";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s | Admin" },
  robots: { index: false, follow: false },
};

/**
 * Admin shell. The frame renders immediately; the session-dependent parts
 * (nav for this role, page content) stream in behind Suspense, as Cache
 * Components requires for request-time data. Every page ALSO calls
 * requireStaff() itself: layouts don't re-run on every navigation, so they
 * are not a security boundary.
 */
export default function AdminShellLayout({ children }: LayoutProps<"/admin">) {
  return (
    <ConfirmProvider>
      <div className="relative isolate min-h-screen overflow-x-clip bg-bone md:flex">
        <div aria-hidden className="absolute inset-x-0 top-0 -z-10 h-96 overflow-hidden mask-b-from-60% print:hidden">
          <Shade className="-top-40 left-[34%] w-[44rem]" />
        </div>
        <Suspense fallback={<aside className="hidden w-60 shrink-0 md:block" />}>
          <Nav />
        </Suspense>
        <main id="main" className="min-w-0 flex-1 px-4 py-6 pb-24 md:px-8 md:py-8">
          <div className="mx-auto max-w-6xl">
            <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
          </div>
        </main>
      </div>
      <Toaster position="bottom-right" richColors closeButton />
    </ConfirmProvider>
  );
}

async function Nav() {
  const staff = await requireStaff();
  const menu = await getPublicMenu(); // cached
  return <AdminNav role={staff.role} name={staff.displayName} restaurant={menu?.location.name ?? "Admin"} />;
}
