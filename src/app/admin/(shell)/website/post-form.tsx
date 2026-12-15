"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ImageUpload } from "@/components/admin/image-upload";
import { RichText } from "@/components/site/rich-text";
import { Button, Card, Field, fieldAria, Input, SaveBar, Switch, Textarea } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import { slugify } from "@/domain/slug";
import type { PostInput } from "@/lib/validation/content";
import { deletePost, savePost } from "@/server/actions/content";

export function PostForm({ id, locationId, initial }: { id: string | null; locationId: string; initial: PostInput }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [saved, setSaved] = useState(initial);
  const [v, setV] = useState(initial);
  const [preview, setPreview] = useState(false);
  const save = useAction(savePost);
  const remove = useAction(deletePost);
  const e = save.fieldErrors;
  const set = (patch: Partial<PostInput>) => setV((s) => ({ ...s, ...patch }));

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    const r = await save.run(id, v);
    if (!r.ok) return;
    setSaved(v);
    if (!id) router.replace(`/admin/website/${r.data.id}`);
  }

  return (
    <form id="post-form" onSubmit={onSubmit} noValidate>
      <SaveBar visible={!id || JSON.stringify(v) !== JSON.stringify(saved)} saving={save.pending} form="post-form" onDiscard={() => (id ? setV(saved) : router.push("/admin/website"))} />
      <div className="grid items-start gap-6 lg:grid-cols-[2fr_1fr]">
        <Card>
          <div className="space-y-5">
            <Field label="Title" htmlFor="title" error={e.title}>
              {/* The address follows the title until the post has been saved. */}
              <Input {...fieldAria("title", e.title)} value={v.title} maxLength={120} onChange={(ev) => set({ title: ev.target.value, ...(!id && { slug: slugify(ev.target.value) }) })} />
            </Field>
            <Field label="Summary" htmlFor="excerpt" error={e.excerpt} hint="One or two sentences. Shown in the blog list and in search results.">
              <Textarea {...fieldAria("excerpt", e.excerpt, true)} value={v.excerpt} maxLength={300} rows={3} onChange={(ev) => set({ excerpt: ev.target.value })} />
            </Field>
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="body" className="text-sm font-medium">Post</label>
                <Button size="sm" variant="ghost" aria-pressed={preview} onClick={() => setPreview(!preview)}>{preview ? "Edit" : "Preview"}</Button>
              </div>
              {preview ? (
                <div className="rounded-lg bg-bone p-6"><RichText source={v.body || "Nothing written yet."} /></div>
              ) : (
                <Textarea {...fieldAria("body", e.body, true)} value={v.body} maxLength={30_000} rows={18} onChange={(ev) => set({ body: ev.target.value })} />
              )}
              {e.body ? <p id="body-error" role="alert" className="mt-1.5 text-sm text-danger">{e.body}</p> : (
                <p id="body-hint" className="mt-1.5 text-sm text-smoke">
                  <code>## Heading</code>, <code>**bold**</code>, <code>*italic*</code>, <code>- list</code>, <code>[link text](/menu)</code>. Leave an empty line between paragraphs.
                </p>
              )}
            </div>
          </div>
        </Card>
        <div className="space-y-6">
          <Card title="Publishing">
            <div className="space-y-5">
              <Switch checked={v.isPublished} onChange={(x) => set({ isPublished: x })} label={v.isPublished ? "Published" : "Draft"} />
              {v.isPublished && (
                <div className="flex flex-wrap gap-3">
                  <Field label="Date" htmlFor="date" error={e.date}><Input {...fieldAria("date", e.date)} type="date" value={v.date} onChange={(ev) => set({ date: ev.target.value })} /></Field>
                  <Field label="Time" htmlFor="time" error={e.time}><Input {...fieldAria("time", e.time)} type="time" value={v.time} onChange={(ev) => set({ time: ev.target.value })} /></Field>
                  <p className="text-sm text-smoke">Pick a later time to schedule it. It appears within the hour.</p>
                </div>
              )}
              <Field label="Web address" htmlFor="slug" error={e.slug} hint={`/blog/${v.slug || "…"}`}>
                <Input {...fieldAria("slug", e.slug, true)} value={v.slug} maxLength={80} onChange={(ev) => set({ slug: ev.target.value })} />
              </Field>
              <Field label="Author (optional)" htmlFor="author" error={e.author}><Input {...fieldAria("author", e.author)} value={v.author} maxLength={80} onChange={(ev) => set({ author: ev.target.value })} /></Field>
            </div>
          </Card>
          <Card title="Photo (optional)">
            <div className="space-y-4">
              <ImageUpload locationId={locationId} value={v.coverPath} alt={v.coverAlt || v.title} onChange={(coverPath) => set({ coverPath })} />
              {v.coverPath && (
                <Field label="Photo description" htmlFor="coverAlt" hint="For people who can't see it.">
                  <Input id="coverAlt" aria-describedby="coverAlt-hint" value={v.coverAlt} maxLength={200} onChange={(ev) => set({ coverAlt: ev.target.value })} />
                </Field>
              )}
            </div>
          </Card>
          {id && (
            <Button variant="danger" disabled={remove.pending} onClick={async () => {
              if (await confirm({ title: `Delete “${saved.title}”?`, body: "This can't be undone. To hide a post instead, switch it back to draft.", confirmLabel: "Delete post", destructive: true }) && (await remove.run(id)).ok) router.replace("/admin/website");
            }}>Delete post</Button>
          )}
        </div>
      </div>
    </form>
  );
}
