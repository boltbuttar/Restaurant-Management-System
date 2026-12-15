"use client";
import { useState, type FormEvent } from "react";
import { Badge, Button, Card, EmptyState, Field, fieldAria, Input, Switch, Textarea } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import type { TestimonialInput } from "@/lib/validation/content";
import { deleteTestimonial, saveTestimonial } from "@/server/actions/content";

type Row = TestimonialInput & { id: string };
const EMPTY: TestimonialInput = { quote: "", author: "", source: "", isPublished: true };

export function Testimonials({ rows }: { rows: Row[] }) {
  const [editing, setEditing] = useState<string | null>(null); // a row id, or "new"
  const confirm = useConfirm();
  const remove = useAction(deleteTestimonial);
  return (
    <div className="space-y-4">
      {editing === "new" ? <Editor id={null} initial={EMPTY} onDone={() => setEditing(null)} /> : <Button variant="primary" onClick={() => setEditing("new")}>Add a testimonial</Button>}
      {rows.length === 0 && editing !== "new" && <EmptyState title="No testimonials yet">The section stays off the home page until you publish one.</EmptyState>}
      {rows.map((r) =>
        editing === r.id ? (
          <Editor key={r.id} id={r.id} initial={{ quote: r.quote, author: r.author, source: r.source, isPublished: r.isPublished }} onDone={() => setEditing(null)} />
        ) : (
          <Card key={r.id}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <figure className="min-w-0 flex-1 text-sm">
                <blockquote>“{r.quote}”</blockquote>
                <figcaption className="mt-2 text-smoke">{r.author}{r.source && `, ${r.source}`}</figcaption>
              </figure>
              <div className="flex items-center gap-2">
                <Badge tone={r.isPublished ? "ok" : "neutral"}>{r.isPublished ? "On the site" : "Hidden"}</Badge>
                <Button size="sm" onClick={() => setEditing(r.id)}>Edit</Button>
                <Button size="sm" variant="danger" disabled={remove.pending} onClick={async () => {
                  if (await confirm({ title: "Delete this testimonial?", body: "This can't be undone.", confirmLabel: "Delete", destructive: true })) await remove.run(r.id);
                }}>Delete</Button>
              </div>
            </div>
          </Card>
        ),
      )}
    </div>
  );
}

function Editor({ id, initial, onDone }: { id: string | null; initial: TestimonialInput; onDone: () => void }) {
  const [v, setV] = useState(initial);
  const save = useAction(saveTestimonial);
  const e = save.fieldErrors;
  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    if ((await save.run(id, v)).ok) onDone();
  }
  return (
    <Card>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Field label="What they said" htmlFor="quote" error={e.quote}><Textarea {...fieldAria("quote", e.quote)} value={v.quote} maxLength={400} onChange={(ev) => setV({ ...v, quote: ev.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="author" error={e.author}><Input {...fieldAria("author", e.author)} value={v.author} maxLength={80} placeholder="Grace H." onChange={(ev) => setV({ ...v, author: ev.target.value })} /></Field>
          <Field label="Where (optional)" htmlFor="source" error={e.source}><Input {...fieldAria("source", e.source)} value={v.source} maxLength={60} placeholder="Google review" onChange={(ev) => setV({ ...v, source: ev.target.value })} /></Field>
        </div>
        <Switch checked={v.isPublished} onChange={(x) => setV({ ...v, isPublished: x })} label="Show on the site" />
        <div className="flex gap-2"><Button type="submit" variant="primary" disabled={save.pending}>{save.pending ? "Saving…" : "Save"}</Button><Button onClick={onDone}>Cancel</Button></div>
      </form>
    </Card>
  );
}
