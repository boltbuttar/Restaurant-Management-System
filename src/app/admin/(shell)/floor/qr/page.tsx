import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { QrCode } from "@/components/qr-code";
import { EmptyState, PageHeader } from "@/components/ui";
import { requireStaff } from "@/server/auth";
import { getBookingSettings, getTables } from "@/server/queries/reservations";
import { siteUrl } from "@/server/seo";
import { PrintButton, RotateQr } from "./qr-actions";

export const metadata: Metadata = { title: "Table QR codes" };

/** One card per table to print, cut and put on the table. */
async function QrPage() {
  const staff = await requireStaff("owner", "manager");
  const [tables, { name }] = await Promise.all([getTables(staff.locationId), getBookingSettings(staff.locationId)]);
  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="Table QR codes"
          description={`Print these once and put them on the tables. They open ${new URL(siteUrl("/")).host} and only take orders while a party is seated.`}
          back={{ href: "/admin/floor", label: "Floor" }}
          actions={tables.length > 0 && <PrintButton />}
        />
      </div>
      {tables.length === 0 ? <EmptyState title="No tables yet">Add tables under Floor first.</EmptyState> : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 print:grid-cols-3">
          {tables.map((t) => (
            <li key={t.id} className="break-inside-avoid rounded-xl border border-line bg-paper p-4 text-center">
              <p className="font-display text-lg">{name}</p>
              <QrCode value={siteUrl(`/t/${t.qr_token}`)} label={`QR code for table ${t.label}`} className="mx-auto my-2 w-full max-w-44" />
              <p className="text-xl font-semibold">Table {t.label}</p>
              <p className="text-sm">Scan to see the menu and order</p>
              <RotateQr tableId={t.id} label={t.label} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default streamed(QrPage);
