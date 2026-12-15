"use client";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { Badge, Button, Card, Checkbox, Field, fieldAria, Input, SaveBar, Select, Switch, Textarea } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import { ALLERGENS, DIETARY_TAGS, PREP_STATIONS, tagLabel } from "@/domain/menu-tags";
import { formatCents, parseDollarsToCents } from "@/domain/money";
import { slugify } from "@/domain/slug";
import type { ItemInput } from "@/lib/validation/menu";
import { deleteItem, saveItem } from "@/server/actions/menu";
import { ImageUpload } from "@/components/admin/image-upload";

type Group = { id: string; name: string; minSelect: number; maxSelect: number; optionCount: number };

export function ItemForm({
  id,
  initial,
  categories,
  groups,
  locationId,
}: {
  id: string | null;
  initial: ItemInput;
  categories: { id: string; name: string }[];
  groups: Group[];
  locationId: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [saved, setSaved] = useState(initial);
  const [v, setV] = useState(initial);
  // New items: keep the URL handle in sync with the name until edited by hand.
  const [slugTouched, setSlugTouched] = useState(id !== null);
  const save = useAction(saveItem);
  const remove = useAction(deleteItem);
  const errors = save.fieldErrors;

  const dirty = useMemo(() => JSON.stringify(v) !== JSON.stringify(saved), [v, saved]);
  const set = <K extends keyof ItemInput>(key: K, value: ItemInput[K]) => setV((s) => ({ ...s, [key]: value }));
  const toggleIn = (key: "allergens" | "dietaryTags", tag: string) =>
    setV((s) => {
      const list = s[key] as string[];
      return { ...s, [key]: list.includes(tag) ? list.filter((t) => t !== tag) : [...list, tag] };
    });

  const groupById = new Map(groups.map((g) => [g.id, g]));
  const attached = v.modifierGroupIds.map((gid) => groupById.get(gid)).filter((g): g is Group => Boolean(g));
  const available = groups.filter((g) => !v.modifierGroupIds.includes(g.id));
  const moveGroup = (index: number, delta: number) =>
    setV((s) => {
      const ids = [...s.modifierGroupIds];
      const [g] = ids.splice(index, 1);
      ids.splice(index + delta, 0, g);
      return { ...s, modifierGroupIds: ids };
    });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const res = await save.run(id, v);
    if (res.ok) {
      setSaved(v);
      if (!id) router.replace(`/admin/menu/items/${res.data.id}`);
    }
  }

  const pricePreview = parseDollarsToCents(v.price);

  return (
    <form id="item-form" onSubmit={onSubmit} noValidate>
      <SaveBar visible={dirty || !id} saving={save.pending} saveLabel={id ? "Save" : "Create item"} form="item-form" onDiscard={() => (id ? setV(saved) : router.push("/admin/menu"))} />

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <Card>
            <div className="space-y-4">
              <Field label="Name" htmlFor="name" error={errors.name}>
                <Input
                  {...fieldAria("name", errors.name)}
                  value={v.name}
                  maxLength={120}
                  onChange={(e) => {
                    const name = e.target.value;
                    setV((s) => ({ ...s, name, slug: slugTouched ? s.slug : slugify(name, 120) }));
                  }}
                  required
                />
              </Field>
              <Field label="Description" htmlFor="description" error={errors.description} hint="Shown on the menu. One or two short sentences.">
                <Textarea {...fieldAria("description", errors.description, true)} value={v.description} maxLength={1000} onChange={(e) => set("description", e.target.value)} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Price (USD)" htmlFor="price" error={errors.price} hint={pricePreview != null ? `Shows as ${formatCents(pricePreview)}` : undefined}>
                  <div className="relative">
                    <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-smoke">$</span>
                    <Input {...fieldAria("price", errors.price, true)} inputMode="decimal" value={v.price} onChange={(e) => set("price", e.target.value)} className="tabular pl-7" required />
                  </div>
                </Field>
                <Field label="Category" htmlFor="categoryId" error={errors.categoryId}>
                  <Select {...fieldAria("categoryId", errors.categoryId)} value={v.categoryId} onChange={(e) => set("categoryId", e.target.value)} required>
                    <option value="" disabled>
                      Choose…
                    </option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </div>
          </Card>

          <Card title="Modifiers">
            <p className="mb-3 text-sm text-smoke">
              Options guests choose when ordering (sizes, add-ons). For a meal or combo, attach the &ldquo;Choose a side&rdquo; and
              &ldquo;Choose a drink&rdquo; groups.
            </p>
            {attached.length > 0 && (
              <ol className="mb-3 divide-y divide-line rounded-lg border border-line">
                {attached.map((g, i) => (
                  <li key={g.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <span className="flex-1">
                      <span className="font-medium">{g.name}</span>{" "}
                      <span className="text-smoke">
                        · {g.optionCount} options · {g.minSelect > 0 ? `required, pick ${g.minSelect === g.maxSelect ? g.minSelect : `${g.minSelect}–${g.maxSelect}`}` : `optional, up to ${g.maxSelect}`}
                      </span>
                    </span>
                    <Button size="sm" variant="ghost" aria-label={`Move ${g.name} up`} disabled={i === 0} onClick={() => moveGroup(i, -1)}>
                      <ArrowUp className="size-4" />
                    </Button>
                    <Button size="sm" variant="ghost" aria-label={`Move ${g.name} down`} disabled={i === attached.length - 1} onClick={() => moveGroup(i, 1)}>
                      <ArrowDown className="size-4" />
                    </Button>
                    <Button size="sm" variant="ghost" aria-label={`Remove ${g.name}`} onClick={() => set("modifierGroupIds", v.modifierGroupIds.filter((x) => x !== g.id))}>
                      <X className="size-4" />
                    </Button>
                  </li>
                ))}
              </ol>
            )}
            {available.length > 0 ? (
              <Select
                aria-label="Add a modifier group"
                value=""
                onChange={(e) => e.target.value && set("modifierGroupIds", [...v.modifierGroupIds, e.target.value])}
              >
                <option value="">Add a modifier group…</option>
                {available.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </Select>
            ) : (
              groups.length === 0 && <p className="text-sm text-smoke">No modifier groups yet. Create them under Modifiers.</p>
            )}
            <div className="mt-4">
              <Checkbox label="This is a meal / combo (shown with a “Meal” badge)" checked={v.isCombo} onChange={(e) => set("isCombo", e.target.checked)} />
            </div>
          </Card>

          <Card title="Allergens and dietary info">
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Contains (major US allergens)</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ALLERGENS.map((a) => (
                  <Checkbox key={a} label={tagLabel(a)} checked={v.allergens.includes(a)} onChange={() => toggleIn("allergens", a)} />
                ))}
              </div>
            </fieldset>
            <fieldset className="mt-5">
              <legend className="mb-2 text-sm font-medium">Dietary tags</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {DIETARY_TAGS.map((t) => (
                  <Checkbox key={t} label={tagLabel(t)} checked={v.dietaryTags.includes(t)} onChange={() => toggleIn("dietaryTags", t)} />
                ))}
              </div>
            </fieldset>
            <div className="mt-5 max-w-40">
              <Field label="Calories" htmlFor="calories" error={errors.calories}>
                <Input {...fieldAria("calories", errors.calories)} inputMode="numeric" value={v.calories} onChange={(e) => set("calories", e.target.value)} />
              </Field>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Status">
            <Switch checked={v.isAvailable} onChange={(x) => set("isAvailable", x)} label={v.isAvailable ? "Available to order" : "Sold out"} />
            <p className="mt-2 text-xs text-smoke">Sold-out items stay on the menu, marked unavailable.</p>
          </Card>

          <Card title="Photo">
            <ImageUpload locationId={locationId} value={v.imagePath} onChange={(p) => set("imagePath", p)} alt={v.imageAlt || v.name} />
            {v.imagePath && (
              <Field className="mt-3" label="Photo description" htmlFor="imageAlt" hint="For screen readers and Google Images." error={errors.imageAlt}>
                <Input {...fieldAria("imageAlt", errors.imageAlt, true)} value={v.imageAlt} maxLength={200} onChange={(e) => set("imageAlt", e.target.value)} placeholder={v.name} />
              </Field>
            )}
          </Card>

          <Card title="Kitchen and tax">
            <div className="space-y-4">
              <Field label="Prep station" htmlFor="prepStation" hint="Routes the item to the right KDS screen.">
                <Select {...fieldAria("prepStation", undefined, true)} value={v.prepStation} onChange={(e) => set("prepStation", e.target.value as ItemInput["prepStation"])}>
                  {PREP_STATIONS.map((s) => (
                    <option key={s} value={s}>
                      {tagLabel(s)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Checkbox label="Exempt from sales tax" checked={v.taxExempt} onChange={(e) => set("taxExempt", e.target.checked)} />
            </div>
          </Card>

          <Card title="Search and URL">
            <Field label="URL handle" htmlFor="slug" error={errors.slug} hint={`/menu/item/${v.slug || "…"}`}>
              <Input
                {...fieldAria("slug", errors.slug, true)}
                value={v.slug}
                maxLength={120}
                onChange={(e) => {
                  setSlugTouched(true);
                  set("slug", e.target.value);
                }}
              />
            </Field>
          </Card>

          {id && (
            <Button
              variant="danger"
              className="w-full"
              disabled={remove.pending}
              onClick={async () => {
                const yes = await confirm({
                  title: `Delete “${saved.name}”?`,
                  body: "It disappears from the menu and the website right away. This can't be undone. Mark it sold out to hide it temporarily.",
                  confirmLabel: "Delete item",
                  destructive: true,
                });
                if (yes && (await remove.run(id)).ok) router.replace("/admin/menu");
              }}
            >
              Delete item
            </Button>
          )}
          {!v.isAvailable && <Badge tone="danger">Currently sold out</Badge>}
        </div>
      </div>
    </form>
  );
}
