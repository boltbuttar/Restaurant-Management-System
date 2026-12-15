import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { streamed } from "@/components/admin/page-skeleton";
import { PageHeader } from "@/components/ui";
import { isNotificationKind, NOTIFICATIONS } from "@/domain/notifications";
import { requireStaff } from "@/server/auth";
import { getLocation, getTemplates } from "@/server/queries/settings";
import { TemplateForm } from "./template-form";

export const metadata: Metadata = { title: "Edit email" };

async function EmailPage({ params }: PageProps<"/admin/settings/emails/[kind]">) {
  const staff = await requireStaff("owner", "manager");
  const { kind } = await params;
  if (!isNotificationKind(kind)) notFound();
  const [templates, l] = await Promise.all([getTemplates(staff.locationId), getLocation(staff.locationId)]);
  const t = templates.get(kind);
  const text = t ?? NOTIFICATIONS[kind].defaults;
  return (
    <>
      <PageHeader title={NOTIFICATIONS[kind].label} description={NOTIFICATIONS[kind].when} back={{ href: "/admin/settings/emails", label: "Emails" }} />
      <TemplateForm
        key={t?.updated_at ?? "default"}
        kind={kind}
        restaurant={l.name}
        isCustom={Boolean(t)}
        initial={{ subject: text.subject, heading: text.heading, body: text.body, isEnabled: t?.is_enabled ?? true }}
      />
    </>
  );
}

export default streamed(EmailPage);
