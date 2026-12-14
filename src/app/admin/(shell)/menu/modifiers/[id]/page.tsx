import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/ui";
import { centsToDecimalString } from "@/domain/money";
import { requireStaff } from "@/server/auth";
import { getModifierGroup } from "@/server/queries/menu";
import { GroupForm } from "../group-form";

export const metadata: Metadata = { title: "Edit modifier group" };

async function EditModifierGroupPage({ params }: PageProps<"/admin/menu/modifiers/[id]">) {
  const staff = await requireStaff("owner", "manager");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const g = await getModifierGroup(staff.locationId, id);
  return (
    <>
      <PageHeader title={g.name} description={`Used by ${g.usedBy} item${g.usedBy === 1 ? "" : "s"}`} back={{ href: "/admin/menu/modifiers", label: "Modifiers" }} />
      <GroupForm
        key={g.updated_at + g.options.map((o) => o.id).join()}
        id={g.id}
        usedBy={g.usedBy}
        initial={{
          name: g.name,
          minSelect: g.min_select,
          maxSelect: g.max_select,
          options: g.options.map((o) => ({ id: o.id, name: o.name, price: centsToDecimalString(o.price_delta_cents), isAvailable: o.is_available })),
        }}
      />
    </>
  );
}

export default streamed(EditModifierGroupPage);
