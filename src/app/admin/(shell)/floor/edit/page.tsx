import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/server/auth";
import { getTables } from "@/server/queries/reservations";
import { FloorEditor } from "./floor-editor";

export const metadata: Metadata = { title: "Edit floor layout" };

async function EditFloorPage() {
  const staff = await requireStaff("owner", "manager");
  const tables = await getTables(staff.locationId);
  return (
    <>
      <PageHeader title="Edit layout" description="Drag tables into place, or select one and use the arrow keys." back={{ href: "/admin/floor", label: "Floor" }} />
      <FloorEditor
        initial={tables.map((t) => ({
          id: t.id, label: t.label, area: t.area, seats_min: t.seats_min, seats_max: t.seats_max,
          shape: t.shape === "round" ? "round" : "square", x: t.x, y: t.y, w: t.w, h: t.h, is_bookable: t.is_bookable,
        }))}
      />
    </>
  );
}

export default streamed(EditFloorPage);
