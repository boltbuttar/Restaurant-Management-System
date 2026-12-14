import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/server/auth";
import { GroupForm } from "../group-form";

export const metadata: Metadata = { title: "Add modifier group" };

async function NewModifierGroupPage() {
  await requireStaff("owner", "manager");
  return (
    <>
      <PageHeader title="Add modifier group" back={{ href: "/admin/menu/modifiers", label: "Modifiers" }} />
      <GroupForm id={null} usedBy={0} initial={{ name: "", minSelect: 0, maxSelect: 1, options: [{ name: "", price: "0.00", isAvailable: true }] }} />
    </>
  );
}

export default streamed(NewModifierGroupPage);
