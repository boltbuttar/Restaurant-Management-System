import type { Metadata } from "next";
import Link from "next/link";
import { streamed } from "@/components/admin/page-skeleton";
import { Badge, PageHeader } from "@/components/ui";
import { formatSlot } from "@/domain/hours";
import { NOTIFICATION_KINDS, NOTIFICATIONS } from "@/domain/notifications";
import { requireStaff } from "@/server/auth";
import { isEmailConfigured } from "@/server/email";
import { getToday } from "@/server/queries/reports";
import { getEmailActivity, getTemplates } from "@/server/queries/settings";

export const metadata: Metadata = { title: "Emails" };

async function EmailsPage() {
  const staff = await requireStaff("owner", "manager");
  const [templates, activity, { timeZone }] = await Promise.all([getTemplates(staff.locationId), getEmailActivity(staff.locationId), getToday(staff.locationId)]);
  return (
    <>
      <PageHeader title="Emails" description={`What guests receive. ${activity.sent} sent in the last 24 hours; the free Resend plan allows 100 a day.`} />
      {!isEmailConfigured() && (
        <p role="status" className="mb-6 rounded-lg bg-warn/10 px-4 py-3 text-sm text-warn">Email isn&apos;t set up yet, so nothing is sent. Add RESEND_API_KEY and EMAIL_FROM (see README).</p>
      )}
      {activity.problems.length > 0 && (
        <div role="alert" className="mb-6 rounded-lg bg-danger/5 px-4 py-3 text-sm">
          <p className="font-medium text-danger">Some emails were not sent in the last 24 hours</p>
          <ul className="mt-2 space-y-1">
            {activity.problems.map((p) => <li key={p.id}>{formatSlot(new Date(p.at), new Date(), timeZone)}, {p.label}: {p.error}</li>)}
          </ul>
        </div>
      )}
      <ul className="divide-y divide-line rounded-xl border border-line bg-paper">
        {NOTIFICATION_KINDS.map((k) => {
          const t = templates.get(k);
          return (
            <li key={k}>
              <Link href={`/admin/settings/emails/${k}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-mist">
                <span>
                  <span className="block text-sm font-medium">{NOTIFICATIONS[k].label}</span>
                  <span className="block text-sm text-smoke">{NOTIFICATIONS[k].when}</span>
                </span>
                {t && (t.is_enabled ? <Badge tone="accent">Edited</Badge> : <Badge tone="warn">Off</Badge>)}
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export default streamed(EmailsPage);
