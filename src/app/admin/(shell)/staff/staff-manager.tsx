"use client";
import { useState, type FormEvent } from "react";
import { Badge, Button, Card, Field, fieldAria, Input, Select } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import { ROLE_DESCRIPTIONS, STAFF_ROLES } from "@/lib/validation/staff";
import { inviteStaff, updateStaff } from "@/server/actions/staff";
import type { StaffRole } from "@/types/rows";

type Member = { userId: string; name: string; role: StaffRole; isActive: boolean };
const label = (r: string) => r.charAt(0).toUpperCase() + r.slice(1);

export function StaffManager({ members, canManage, currentUserId }: { members: Member[]; canManage: boolean; currentUserId: string }) {
  const update = useAction(updateStaff);
  const confirm = useConfirm();

  return (
    <div className="space-y-6">
      <div className="overflow-x-auto rounded-xl border border-line bg-paper">
        <table className="w-full text-sm">
          <caption className="sr-only">Staff members</caption>
          <thead className="border-b border-line text-left text-xs text-smoke uppercase">
            <tr>
              <th scope="col" className="px-4 py-2 font-medium">Name</th>
              <th scope="col" className="px-4 py-2 font-medium">Role</th>
              <th scope="col" className="px-4 py-2 font-medium">Access</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const self = m.userId === currentUserId;
              return (
                <tr key={m.userId} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 font-medium">
                    {m.name} {self && <Badge>You</Badge>}
                  </td>
                  <td className="px-4 py-3">
                    {canManage && !self ? (
                      <Select
                        aria-label={`Role for ${m.name}`}
                        value={m.role}
                        disabled={update.pending}
                        onChange={(e) => update.run({ userId: m.userId, role: e.target.value as StaffRole, isActive: m.isActive })}
                        className="h-8 w-36"
                      >
                        {STAFF_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {label(r)}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      label(m.role)
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {m.isActive ? <Badge tone="ok">Active</Badge> : <Badge tone="danger">Removed</Badge>}
                    {canManage && !self && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ml-2"
                        disabled={update.pending}
                        onClick={async () => {
                          if (m.isActive) {
                            const yes = await confirm({
                              title: `Remove ${m.name}'s access?`,
                              body: "They're signed out and can't sign in again until you restore access. Their past actions stay in the audit log.",
                              confirmLabel: "Remove access",
                              destructive: true,
                            });
                            if (!yes) return;
                          }
                          await update.run({ userId: m.userId, role: m.role, isActive: !m.isActive });
                        }}
                      >
                        {m.isActive ? "Remove access" : "Restore"}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {canManage && <InviteForm />}

      <Card title="What each role can do">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {STAFF_ROLES.map((r) => (
            <div key={r}>
              <dt className="font-medium">{label(r)}</dt>
              <dd className="text-smoke">{ROLE_DESCRIPTIONS[r]}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}

function InviteForm() {
  const invite = useAction(inviteStaff);
  const [v, setV] = useState({ email: "", displayName: "", role: "waiter" as StaffRole });
  const e = invite.fieldErrors;

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    if ((await invite.run(v)).ok) setV({ email: "", displayName: "", role: "waiter" });
  }

  return (
    <Card title="Invite someone">
      <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-[1fr_1fr_10rem_auto] sm:items-end">
        <Field label="Name" htmlFor="inv-name" error={e.displayName}>
          <Input {...fieldAria("inv-name", e.displayName)} value={v.displayName} maxLength={80} onChange={(ev) => setV((s) => ({ ...s, displayName: ev.target.value }))} autoComplete="off" />
        </Field>
        <Field label="Email" htmlFor="inv-email" error={e.email}>
          <Input {...fieldAria("inv-email", e.email)} type="email" value={v.email} onChange={(ev) => setV((s) => ({ ...s, email: ev.target.value }))} autoComplete="off" />
        </Field>
        <Field label="Role" htmlFor="inv-role">
          <Select id="inv-role" value={v.role} onChange={(ev) => setV((s) => ({ ...s, role: ev.target.value as StaffRole }))}>
            {STAFF_ROLES.map((r) => (
              <option key={r} value={r}>
                {label(r)}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" variant="primary" disabled={invite.pending}>
          {invite.pending ? "Sending…" : "Send invite"}
        </Button>
      </form>
      <p className="mt-3 text-xs text-smoke">They&apos;ll get an email from Supabase Auth with a link to set their password.</p>
    </Card>
  );
}
