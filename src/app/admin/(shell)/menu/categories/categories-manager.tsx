"use client";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import Link from "next/link";
import { useOptimistic, useState, useTransition, type FormEvent } from "react";
import { Badge, Button, Field, fieldAria, Input, Switch, Textarea, cn } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import { formatTime12h } from "@/domain/schedule";
import { slugify } from "@/domain/slug";
import { deleteCategory, reorderCategories, saveCategory } from "@/server/actions/menu";

type Cat = {
  id: string;
  name: string;
  slug: string;
  description: string;
  isActive: boolean;
  availableFrom: string;
  availableTo: string;
  itemCount: number;
};
const EMPTY: Omit<Cat, "id" | "itemCount"> = { name: "", slug: "", description: "", isActive: true, availableFrom: "", availableTo: "" };

export function CategoriesManager({ categories }: { categories: Cat[] }) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [ordered, setOrdered] = useOptimistic(categories, (_s, next: Cat[]) => next);
  const [, startTransition] = useTransition();
  const reorder = useAction(reorderCategories);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = ordered.map((c) => c.id);
    const next = arrayMove(ordered, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id)));
    startTransition(async () => {
      setOrdered(next);
      await reorder.run(next.map((c) => c.id));
    });
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-paper">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ordered.map((c) => c.id)} strategy={verticalListSortingStrategy}>
            <ul className="divide-y divide-line">
              {ordered.map((c) =>
                editing === c.id ? (
                  <li key={c.id} className="p-4">
                    <CategoryForm id={c.id} initial={c} onDone={() => setEditing(null)} itemCount={c.itemCount} />
                  </li>
                ) : (
                  <SortableRow key={c.id} cat={c} onEdit={() => setEditing(c.id)} />
                ),
              )}
            </ul>
          </SortableContext>
        </DndContext>
        {ordered.length === 0 && <p className="p-6 text-center text-sm text-smoke">No categories yet.</p>}
      </div>

      {editing === "new" ? (
        <div className="rounded-xl border border-line bg-paper p-4">
          <CategoryForm id={null} initial={EMPTY} onDone={() => setEditing(null)} itemCount={0} />
        </div>
      ) : (
        <Button variant="primary" onClick={() => setEditing("new")}>
          Add category
        </Button>
      )}
    </div>
  );
}

function SortableRow({ cat, onEdit }: { cat: Cat; onEdit: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: cat.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("flex items-center gap-3 px-3 py-3", isDragging && "relative z-10 bg-paper shadow-lg")}
    >
      <button type="button" className="cursor-grab rounded p-1 text-smoke hover:bg-mist" aria-label={`Drag to reorder ${cat.name}`} {...attributes} {...listeners}>
        <GripVertical className="size-4" />
      </button>
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {cat.name} {!cat.isActive && <Badge>Hidden</Badge>}
        </p>
        <p className="text-sm text-smoke">
          <Link href={`/admin/menu?category=${cat.id}`} className="hover:underline">
            {cat.itemCount} item{cat.itemCount === 1 ? "" : "s"}
          </Link>
          {cat.availableFrom && ` · served ${formatTime12h(cat.availableFrom)}–${formatTime12h(cat.availableTo)}`}
        </p>
      </div>
      <Button size="sm" variant="ghost" onClick={onEdit}>
        Edit
      </Button>
    </li>
  );
}

function CategoryForm({
  id,
  initial,
  onDone,
  itemCount,
}: {
  id: string | null;
  initial: Omit<Cat, "id" | "itemCount">;
  onDone: () => void;
  itemCount: number;
}) {
  const [v, setV] = useState(initial);
  const [slugTouched, setSlugTouched] = useState(id !== null);
  const save = useAction(saveCategory);
  const remove = useAction(deleteCategory);
  const confirm = useConfirm();
  const e = save.fieldErrors;
  const p = id ?? "new";

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    if ((await save.run(id, v)).ok) onDone();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor={`${p}-name`} error={e.name}>
          <Input
            {...fieldAria(`${p}-name`, e.name)}
            value={v.name}
            maxLength={80}
            autoFocus
            onChange={(ev) => {
              const name = ev.target.value;
              setV((s) => ({ ...s, name, slug: slugTouched ? s.slug : slugify(name) }));
            }}
          />
        </Field>
        <Field label="URL handle" htmlFor={`${p}-slug`} error={e.slug} hint={`/menu/${v.slug || "…"}`}>
          <Input
            {...fieldAria(`${p}-slug`, e.slug, true)}
            value={v.slug}
            maxLength={80}
            onChange={(ev) => {
              setSlugTouched(true);
              setV((s) => ({ ...s, slug: ev.target.value }));
            }}
          />
        </Field>
      </div>
      <Field label="Description" htmlFor={`${p}-desc`} error={e.description}>
        <Textarea {...fieldAria(`${p}-desc`, e.description)} value={v.description} maxLength={500} onChange={(ev) => setV((s) => ({ ...s, description: ev.target.value }))} className="min-h-16" />
      </Field>
      <fieldset>
        <legend className="text-sm font-medium">Served only between (optional)</legend>
        <p className="text-sm text-smoke">For breakfast or late-night menus. Leave empty to serve all day.</p>
        <div className="mt-2 flex flex-wrap items-start gap-2">
          <Input type="time" aria-label="Served from" value={v.availableFrom} onChange={(ev) => setV((s) => ({ ...s, availableFrom: ev.target.value }))} className="w-36" />
          <span className="pt-2 text-sm">to</span>
          <div>
            <Input type="time" {...fieldAria(`${p}-to`, e.availableTo)} aria-label="Served until" value={v.availableTo} onChange={(ev) => setV((s) => ({ ...s, availableTo: ev.target.value }))} className="w-36" />
            {e.availableTo && <p id={`${p}-to-error`} role="alert" className="mt-1 text-sm text-danger">{e.availableTo}</p>}
          </div>
        </div>
      </fieldset>
      <Switch checked={v.isActive} onChange={(x) => setV((s) => ({ ...s, isActive: x }))} label={v.isActive ? "Visible on the menu" : "Hidden from the menu"} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={save.pending}>
          {save.pending ? "Saving…" : id ? "Save" : "Create category"}
        </Button>
        <Button onClick={onDone}>Cancel</Button>
        {id && (
          <Button
            variant="danger"
            className="ml-auto"
            disabled={remove.pending}
            onClick={async () => {
              if (itemCount > 0) {
                await confirm({ title: "This category isn't empty", body: `Move or delete its ${itemCount} item(s) first.`, confirmLabel: "OK" });
                return;
              }
              const yes = await confirm({ title: `Delete “${initial.name}”?`, confirmLabel: "Delete", destructive: true });
              if (yes && (await remove.run(id)).ok) onDone();
            }}
          >
            Delete
          </Button>
        )}
      </div>
    </form>
  );
}
