"use client";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, ImageIcon, Search } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useOptimistic, useState, useTransition } from "react";
import { Badge, Button, EmptyState, Input, Select, Switch, cn } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import { formatCents } from "@/domain/money";
import { menuImageUrl } from "@/lib/images";
import { bulkUpdateItems, reorderItems, setItemAvailability } from "@/server/actions/menu";
import type { ItemListRow } from "@/server/queries/menu";

type Category = { id: string; name: string };
type Status = "all" | "available" | "sold_out";

export function ItemsTable({
  items,
  categories,
  editable,
  initialCategoryId = "",
}: {
  items: ItemListRow[];
  categories: Category[];
  editable: boolean;
  initialCategoryId?: string;
}) {
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState(initialCategoryId);
  const [status, setStatus] = useState<Status>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [optimistic, applyOptimistic] = useOptimistic(
    items,
    (state, patch: { ids: string[]; is_available?: boolean; order?: string[] }) => {
      let next = state.map((i) =>
        patch.ids.includes(i.id) && patch.is_available !== undefined ? { ...i, is_available: patch.is_available } : i,
      );
      if (patch.order) {
        const pos = new Map(patch.order.map((id, idx) => [id, idx]));
        next = [...next].sort((a, b) => (pos.get(a.id) ?? Infinity) - (pos.get(b.id) ?? Infinity) || a.sort - b.sort);
      }
      return next;
    },
  );
  const [, startTransition] = useTransition();
  const categoryName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const categoryOrder = useMemo(() => new Map(categories.map((c, i) => [c.id, i])), [categories]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return optimistic
      .filter((i) => !categoryId || i.category_id === categoryId)
      .filter((i) => status === "all" || (status === "available") === i.is_available)
      .filter((i) => !q || i.name.toLowerCase().includes(q) || i.slug.includes(q))
      .sort((a, b) => (categoryOrder.get(a.category_id) ?? 0) - (categoryOrder.get(b.category_id) ?? 0) || a.sort - b.sort);
  }, [optimistic, query, categoryId, status, categoryOrder]);

  // Drag-to-reorder only makes sense when looking at one whole category.
  const canReorder = editable && Boolean(categoryId) && !query && status === "all";

  const toggle = useAction(setItemAvailability);
  function setAvailable(id: string, value: boolean) {
    startTransition(async () => {
      applyOptimistic({ ids: [id], is_available: value });
      await toggle.run(id, value);
    });
  }

  const reorder = useAction(reorderItems);
  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = visible.map((i) => i.id);
    const next = arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id)));
    startTransition(async () => {
      applyOptimistic({ ids: [], order: next });
      await reorder.run(next);
    });
  }

  const allVisibleSelected = visible.length > 0 && visible.every((i) => selected.has(i.id));
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  if (items.length === 0) {
    return (
      <EmptyState
        title="Your menu is empty"
        action={editable && <Link href="/admin/menu/items/new" className="text-ember underline">Add your first item</Link>}
      >
        Add items one by one, or import a whole menu from a CSV file.
      </EmptyState>
    );
  }

  return (
    <div className="rounded-xl border border-line bg-paper">
      {/* Filters */}
      <div className="flex flex-wrap gap-2 border-b border-line p-3">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-smoke" aria-hidden />
          <Input
            type="search"
            placeholder="Search items"
            aria-label="Search items"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select aria-label="Filter by category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="w-auto">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as Status)} className="w-auto">
          <option value="all">Any status</option>
          <option value="available">Available</option>
          <option value="sold_out">Sold out</option>
        </Select>
      </div>

      {editable && selected.size > 0 && (
        <BulkBar ids={[...selected]} categories={categories} onDone={() => setSelected(new Set())} />
      )}

      {editable && !canReorder && (
        <p className="border-b border-line px-4 py-2 text-xs text-smoke">Tip: pick one category to drag items into order.</p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Menu items</caption>
          <thead className="border-b border-line text-left text-xs text-smoke uppercase">
            <tr>
              {editable && (
                <th scope="col" className="w-10 px-4 py-2">
                  <input
                    type="checkbox"
                    aria-label="Select all visible items"
                    className="size-4 accent-ember"
                    checked={allVisibleSelected}
                    onChange={() =>
                      setSelected(allVisibleSelected ? new Set() : new Set([...selected, ...visible.map((i) => i.id)]))
                    }
                  />
                </th>
              )}
              {canReorder && <th scope="col" className="w-8"><span className="sr-only">Reorder</span></th>}
              <th scope="col" className="px-2 py-2 font-medium">Item</th>
              <th scope="col" className="hidden px-2 py-2 font-medium sm:table-cell">Category</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Price</th>
              <th scope="col" className="px-4 py-2 font-medium">Available</th>
            </tr>
          </thead>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={visible.map((i) => i.id)} strategy={verticalListSortingStrategy} disabled={!canReorder}>
              <tbody>
                {visible.map((item) => (
                  <Row
                    key={item.id}
                    item={item}
                    categoryName={categoryName.get(item.category_id) ?? ""}
                    editable={editable}
                    sortable={canReorder}
                    selected={selected.has(item.id)}
                    onSelect={(v) => {
                      const next = new Set(selected);
                      if (v) next.add(item.id);
                      else next.delete(item.id);
                      setSelected(next);
                    }}
                    onAvailable={(v) => setAvailable(item.id, v)}
                  />
                ))}
              </tbody>
            </SortableContext>
          </DndContext>
        </table>
        {visible.length === 0 && <p className="px-4 py-10 text-center text-sm text-smoke">No items match these filters.</p>}
      </div>
    </div>
  );
}

function Row({
  item,
  categoryName,
  editable,
  sortable,
  selected,
  onSelect,
  onAvailable,
}: {
  item: ItemListRow;
  categoryName: string;
  editable: boolean;
  sortable: boolean;
  selected: boolean;
  onSelect: (v: boolean) => void;
  onAvailable: (v: boolean) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: !sortable });
  return (
    <tr
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("border-b border-line last:border-0 hover:bg-mist/60", isDragging && "relative z-10 bg-paper shadow-lg", selected && "bg-ember/5")}
    >
      {editable && (
        <td className="px-4 py-2">
          <input
            type="checkbox"
            aria-label={`Select ${item.name}`}
            className="size-4 accent-ember"
            checked={selected}
            onChange={(e) => onSelect(e.target.checked)}
          />
        </td>
      )}
      {sortable && (
        <td className="py-2">
          <button
            type="button"
            className="cursor-grab rounded p-1 text-smoke hover:bg-mist active:cursor-grabbing"
            aria-label={`Drag to reorder ${item.name}`}
            {...attributes}
            {...listeners}
          >
            <GripVertical className="size-4" />
          </button>
        </td>
      )}
      <td className="px-2 py-2">
        <div className="flex items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-mist">
            {item.image_path ? (
              <Image src={menuImageUrl(item.image_path, 640)} alt="" width={40} height={40} unoptimized className="size-10 object-cover" />
            ) : (
              <ImageIcon className="size-4 text-ash" aria-hidden />
            )}
          </div>
          <div className="min-w-0">
            {editable ? (
              <Link href={`/admin/menu/items/${item.id}`} className="font-medium hover:underline">
                {item.name}
              </Link>
            ) : (
              <span className="font-medium">{item.name}</span>
            )}
            <div className="mt-0.5 flex gap-1">
              {item.is_combo && <Badge tone="accent">Meal</Badge>}
              {!item.is_available && <Badge tone="danger">Sold out</Badge>}
            </div>
          </div>
        </div>
      </td>
      <td className="hidden px-2 py-2 text-smoke sm:table-cell">{categoryName}</td>
      <td className="tabular px-2 py-2 text-right">{formatCents(item.price_cents)}</td>
      <td className="px-4 py-2">
        <Switch checked={item.is_available} onChange={onAvailable} label={`${item.name} available`} srOnlyLabel />
      </td>
    </tr>
  );
}

function BulkBar({ ids, categories, onDone }: { ids: string[]; categories: Category[]; onDone: () => void }) {
  const confirm = useConfirm();
  const bulk = useAction(bulkUpdateItems);
  const [mode, setMode] = useState<"none" | "move" | "price">("none");
  const [target, setTarget] = useState(categories[0]?.id ?? "");
  const [percent, setPercent] = useState("5");
  const [round, setRound] = useState<1 | 5 | 10 | 25 | 50 | 100>(5);
  const n = ids.length;

  async function run(input: Parameters<typeof bulkUpdateItems>[0]) {
    const res = await bulk.run(input);
    if (res.ok) {
      setMode("none");
      onDone();
    }
  }

  return (
    <div role="region" aria-label="Bulk actions" className="flex flex-wrap items-center gap-2 border-b border-line bg-ember/5 px-4 py-2">
      <span className="mr-2 text-sm font-medium">{n} selected</span>
      <Button size="sm" disabled={bulk.pending} onClick={() => run({ action: "set_available", ids, value: true })}>
        Mark available
      </Button>
      <Button size="sm" disabled={bulk.pending} onClick={() => run({ action: "set_available", ids, value: false })}>
        Mark sold out
      </Button>
      <Button size="sm" disabled={bulk.pending} onClick={() => setMode(mode === "move" ? "none" : "move")} aria-expanded={mode === "move"}>
        Move to…
      </Button>
      <Button size="sm" disabled={bulk.pending} onClick={() => setMode(mode === "price" ? "none" : "price")} aria-expanded={mode === "price"}>
        Change price…
      </Button>
      <Button
        size="sm"
        variant="danger"
        disabled={bulk.pending}
        onClick={async () => {
          const yes = await confirm({
            title: `Delete ${n} item${n === 1 ? "" : "s"}?`,
            body: "They disappear from the menu and the website right away. This can't be undone. To hide items temporarily, mark them sold out instead.",
            confirmLabel: "Delete",
            destructive: true,
          });
          if (yes) await run({ action: "delete", ids });
        }}
      >
        Delete
      </Button>

      {mode === "move" && (
        <div className="flex w-full flex-wrap items-center gap-2 pt-1">
          <Select aria-label="Target category" value={target} onChange={(e) => setTarget(e.target.value)} className="h-8 w-auto">
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Button size="sm" variant="primary" disabled={bulk.pending} onClick={() => run({ action: "move", ids, categoryId: target })}>
            Move {n}
          </Button>
        </div>
      )}
      {mode === "price" && (
        <div className="flex w-full flex-wrap items-center gap-2 pt-1 text-sm">
          <label htmlFor="bulk-percent">Change by</label>
          <Input
            id="bulk-percent"
            type="number"
            step="0.5"
            min={-90}
            max={500}
            value={percent}
            onChange={(e) => setPercent(e.target.value)}
            className="h-8 w-24"
          />
          <span>%, rounded to</span>
          <Select aria-label="Rounding" value={round} onChange={(e) => setRound(Number(e.target.value) as typeof round)} className="h-8 w-auto">
            <option value={1}>1¢</option>
            <option value={5}>5¢</option>
            <option value={25}>25¢</option>
            <option value={50}>50¢</option>
            <option value={100}>$1</option>
          </Select>
          <Button
            size="sm"
            variant="primary"
            disabled={bulk.pending || !Number.isFinite(Number(percent)) || percent === ""}
            onClick={async () => {
              const p = Number(percent);
              const yes = await confirm({
                title: `${p >= 0 ? "Raise" : "Lower"} ${n} price${n === 1 ? "" : "s"} by ${Math.abs(p)}%?`,
                body: "New prices show on the website immediately.",
                confirmLabel: "Change prices",
              });
              if (yes) await run({ action: "adjust_price", ids, percent: p, roundCents: round });
            }}
          >
            Apply
          </Button>
        </div>
      )}
    </div>
  );
}
