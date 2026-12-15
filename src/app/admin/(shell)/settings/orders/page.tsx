import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/server/auth";
import { readDineIn, readOrdering } from "@/server/public-menu";
import { getOpsSettings } from "@/server/queries/orders";
import { getLocation } from "@/server/queries/settings";
import { OrderingForm } from "./ordering-form";

export const metadata: Metadata = { title: "Orders & tax" };

/** 887.5 basis points -> "8.875" */
const percent = (bps: number) => String(Number((Number(bps) / 100).toFixed(4)));

async function OrderSettingsPage() {
  const staff = await requireStaff("owner");
  const [l, ops] = await Promise.all([getLocation(staff.locationId), getOpsSettings(staff.locationId)]);
  const o = readOrdering(l.settings);
  return (
    <>
      <PageHeader title="Orders & tax" description="Changes apply to new orders right away." />
      <OrderingForm
        initial={{
          taxRate: percent(l.tax_rate_bps), serviceCharge: percent(l.service_charge_bps),
          onlineOrdering: o.enabled, tableOrdering: readDineIn(l.settings).tableOrdering, pickupLeadMinutes: String(o.leadMinutes),
          slotIntervalMinutes: String(o.intervalMinutes), pickupHorizonHours: String(o.horizonHours), lateOrderMinutes: String(ops.lateMinutes),
        }}
      />
    </>
  );
}

export default streamed(OrderSettingsPage);
