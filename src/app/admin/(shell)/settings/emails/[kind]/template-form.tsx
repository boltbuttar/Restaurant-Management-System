"use client";
import { useRef } from "react";
import { Button, Card, Field, fieldAria, Input, SaveBar, Switch, Textarea } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import { useForm } from "@/components/ui/use-form";
import { fillTemplate, NOTIFICATIONS, PLACEHOLDERS, sampleValues, type NotificationKind } from "@/domain/notifications";
import type { TemplateInput } from "@/lib/validation/settings";
import { resetTemplate, saveTemplate, sendTestEmail } from "@/server/actions/settings";

type Part = "subject" | "heading" | "body";

export function TemplateForm({ kind, restaurant, isCustom, initial }: { kind: NotificationKind; restaurant: string; isCustom: boolean; initial: TemplateInput }) {
  const f = useForm(initial, (v: TemplateInput) => saveTemplate(kind, v));
  const reset = useAction(resetTemplate);
  const test = useAction(sendTestEmail);
  const confirm = useConfirm();
  // Placeholders go where the cursor last was.
  const last = useRef<{ part: Part; at: number }>({ part: "body", at: initial.body.length });
  const errors = { ...f.errors, ...test.fieldErrors };
  const values = { ...sampleValues(kind), restaurant };
  const preview = (p: Part) => fillTemplate(f.v[p], values);

  const track = (part: Part) => (e: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => {
    last.current = { part, at: e.currentTarget.selectionStart ?? e.currentTarget.value.length };
  };
  function insert(token: string) {
    const { part, at } = last.current;
    f.set({ [part]: f.v[part].slice(0, at) + token + f.v[part].slice(at) });
    last.current = { part, at: at + token.length };
  }
  const bind = (part: Part) => ({
    ...fieldAria(part, errors[part]),
    value: f.v[part],
    onChange: (e: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => { f.set({ [part]: e.currentTarget.value }); track(part)(e); },
    onSelect: track(part),
  });

  return (
    <form id="template-form" onSubmit={f.onSubmit} noValidate>
      <SaveBar visible={f.dirty} saving={f.saving} form="template-form" onDiscard={f.discard} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <div className="space-y-5">
            <Switch checked={f.v.isEnabled} onChange={(x) => f.set({ isEnabled: x })} label={f.v.isEnabled ? "Sending" : "Off: guests won't get this email"} />
            <Field label="Subject" htmlFor="subject" error={errors.subject}><Input {...bind("subject")} maxLength={120} /></Field>
            <Field label="Heading" htmlFor="heading" error={errors.heading}><Input {...bind("heading")} maxLength={120} /></Field>
            <Field label="Message" htmlFor="body" error={errors.body}><Textarea {...bind("body")} maxLength={1000} rows={7} /></Field>
            <div>
              <p className="text-sm font-medium">Insert</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {NOTIFICATIONS[kind].uses.map((p) => (
                  <button key={p} type="button" title={PLACEHOLDERS[p].label} onClick={() => insert(`{${p}}`)} className="rounded-md border border-line bg-mist px-2 py-1 font-mono text-xs hover:border-ash">
                    {`{${p}}`}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-line pt-5">
              <Button disabled={test.pending} onClick={() => test.run(kind, f.v)}>{test.pending ? "Sending…" : "Send me a test"}</Button>
              {isCustom && (
                <Button variant="ghost" disabled={reset.pending} onClick={async () => {
                  if (await confirm({ title: "Use the original wording?", body: "Your changes to this email will be lost.", confirmLabel: "Use original", destructive: true })) await reset.run(kind);
                }}>
                  Use original wording
                </Button>
              )}
            </div>
          </div>
        </Card>
        <section aria-label="Preview" className="overflow-hidden rounded-xl border border-line bg-paper">
          <p className="border-b border-line px-5 py-3 text-sm"><span className="text-smoke">Subject:</span> {preview("subject")}</p>
          <div className="bg-bone px-6 py-8">
            <p className="text-xs tracking-[0.12em] text-ember uppercase">{restaurant}</p>
            <h2 className="mt-2 mb-3 font-[Georgia,serif] text-3xl">{preview("heading")}</h2>
            <p className="leading-relaxed whitespace-pre-line">{preview("body")}</p>
            <p className="mt-6 rounded-lg border border-dashed border-ash px-4 py-3 text-sm text-smoke">The app adds the details, buttons and your address here.</p>
          </div>
        </section>
      </div>
    </form>
  );
}
