import type { Metadata } from "next";
import { Suspense } from "react";
import { Toaster } from "sonner";
import { WakeLock } from "@/components/ops/wake-lock";
import { requireStaff } from "@/server/auth";
import { getKitchenOrders, getOpsSettings } from "@/server/queries/orders";
import { KitchenScreen } from "./kitchen-screen";

export const metadata: Metadata = { title: "Kitchen", robots: { index: false, follow: false } };

export default function KitchenPage() {
  return (
    <>
      <Suspense fallback={<div aria-busy="true" aria-label="Loading" className="min-h-dvh bg-char" />}>
        <Kitchen />
      </Suspense>
      <WakeLock />
      <Toaster position="bottom-center" richColors />
    </>
  );
}

async function Kitchen() {
  const staff = await requireStaff();
  const [orders, settings] = await Promise.all([getKitchenOrders(staff.locationId), getOpsSettings(staff.locationId)]);
  return <KitchenScreen initial={orders} locationId={staff.locationId} role={staff.role} settings={settings} />;
}
