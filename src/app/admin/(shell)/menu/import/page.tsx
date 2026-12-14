import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { Card, PageHeader, buttonClass } from "@/components/ui";
import { CSV_COLUMNS } from "@/domain/menu-csv";
import { ALLERGENS, DIETARY_TAGS, PREP_STATIONS } from "@/domain/menu-tags";
import { requireStaff } from "@/server/auth";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import / Export" };

async function ImportExportPage() {
  await requireStaff("owner", "manager");
  return (
    <>
      <PageHeader title="Import / Export" description="Edit the whole menu in a spreadsheet, then bring it back." />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Card title="Export">
            <p className="text-sm text-smoke">Download every item as a CSV file you can open in Excel, Numbers or Google Sheets.</p>
            {/* Plain link: a file download, not a client navigation. */}
            <a href="/admin/menu/export" className={`${buttonClass("secondary")} mt-4`} download>
              Download menu.csv
            </a>
          </Card>
          <Card title="Import">
            <ImportForm />
          </Card>
        </div>
        <Card title="File format">
          <div className="space-y-3 text-sm text-smoke">
            <p>
              One row per item. Required columns: <b className="text-char">category</b>, <b className="text-char">name</b>,{" "}
              <b className="text-char">price</b>. Items are matched by <b className="text-char">slug</b>: an existing slug updates that item, a new one creates it. Missing categories are created.
            </p>
            <p>Columns: {CSV_COLUMNS.join(", ")}.</p>
            <p>Lists use “|”, e.g. <code>milk|eggs</code>. Yes/no columns accept yes, no, true, false.</p>
            <p>Allergens: {ALLERGENS.join(", ")}.</p>
            <p>Dietary tags: {DIETARY_TAGS.join(", ")}.</p>
            <p>Prep stations: {PREP_STATIONS.join(", ")}.</p>
            <p>Modifiers and photos aren&apos;t in the file; edit those here in the admin. Items missing from the file are left alone (import never deletes).</p>
          </div>
        </Card>
      </div>
    </>
  );
}

export default streamed(ImportExportPage);
