/**
 * GET /admin/reports/export?kind=days|items|orders&from=&to= -> CSV
 * (owner/manager only). Amounts are plain dollars so spreadsheets can add them up.
 */
import { centsToDecimalString as usd } from "@/domain/money";
import { daysCsv, itemsCsv, parseRange, toCsv } from "@/domain/report";
import { staffForAction } from "@/server/auth";
import { exportOrders, getReport, getToday } from "@/server/queries/reports";

const ORDER_FIELDS = ["date", "order", "type", "table", "payment", "payment_status", "items", "discount", "service_charge", "tax", "tip", "total", "refunded"];

export async function GET(request: Request) {
  const staff = await staffForAction("owner", "manager");
  if (!staff) return new Response("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(request.url).searchParams);
  const { from, to } = parseRange(sp, (await getToday(staff.locationId)).today);
  const kind = sp.kind === "items" || sp.kind === "orders" ? sp.kind : "days";

  let csv: string;
  try {
    if (kind === "orders") {
      const rows = [];
      for await (const page of exportOrders(staff.locationId, from, to)) {
        for (const o of page) {
          rows.push([
            o.business_date, o.order_number, o.type, o.table_label, o.payment_method, o.payment_status,
            ...[o.subtotal_cents, o.discount_cents, o.service_charge_cents, o.tax_cents, o.tip_cents, o.total_cents, o.refunded_cents].map(usd),
          ]);
        }
      }
      csv = toCsv(ORDER_FIELDS, rows);
    } else {
      const report = await getReport(staff.locationId, from, to);
      csv = kind === "items" ? itemsCsv(report) : daysCsv(report);
    }
  } catch (e) {
    console.error("[export]", (e as Error).message);
    return new Response("The export failed. Try a shorter date range.", { status: 500 });
  }
  // BOM so Excel opens UTF-8 correctly.
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="sales-${kind}-${from}-to-${to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
