"use client";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { Button, Card, Field, fieldAria, Input, SaveBar, Switch } from "@/components/ui";
import { useConfirm } from "@/components/ui/confirm";
import { useAction } from "@/components/ui/use-action";
import type { ModifierGroupInput } from "@/lib/validation/menu";
import { deleteModifierGroup, saveModifierGroup } from "@/server/actions/menu";

type Option = ModifierGroupInput["options"][number] & { key: string };

export function GroupForm({ id, initial, usedBy }: { id: string | null; initial: ModifierGroupInput; usedBy: number }) {
  const router = useRouter();
  const confirm = useConfirm();
  const withKeys = (g: ModifierGroupInput) => ({ ...g, options: g.options.map((o) => ({ ...o, key: o.id ?? crypto.randomUUID() })) });
  const [saved, setSaved] = useState(() => withKeys(initial));
  const [v, setV] = useState(saved);
  const save = useAction(saveModifierGroup);
  const remove = useAction(deleteModifierGroup);
  const e = save.fieldErrors;
  const dirty = useMemo(() => JSON.stringify(v) !== JSON.stringify(saved), [v, saved]);

  const setOption = (i: number, patch: Partial<Option>) =>
    setV((s) => ({ ...s, options: s.options.map((o, j) => (j === i ? { ...o, ...patch } : o)) }));
  const move = (i: number, d: number) =>
    setV((s) => {
      const options = [...s.options];
      const [o] = options.splice(i, 1);
      options.splice(i + d, 0, o);
      return { ...s, options };
    });

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    const payload: ModifierGroupInput = { ...v, options: v.options.map((o) => ({ id: o.id, name: o.name, price: o.price, isAvailable: o.isAvailable })) };
    const res = await save.run(id, payload);
    if (res.ok) {
      if (!id) router.replace(`/admin/menu/modifiers/${res.data.id}`);
      else {
        setSaved(v);
        router.refresh(); // pick up ids of newly created options
      }
    }
  }

  return (
    <form id="group-form" onSubmit={onSubmit} noValidate className="space-y-6">
      <SaveBar visible={dirty || !id} saving={save.pending} form="group-form" saveLabel={id ? "Save" : "Create group"} onDiscard={() => (id ? setV(saved) : router.push("/admin/menu/modifiers"))} />

      <Card>
        <div className="grid gap-4 sm:grid-cols-[1fr_8rem_8rem]">
          <Field label="Group name" htmlFor="name" error={e.name} hint="Guests see this, e.g. “Choose a side”.">
            <Input {...fieldAria("name", e.name, true)} value={v.name} maxLength={80} onChange={(ev) => setV((s) => ({ ...s, name: ev.target.value }))} />
          </Field>
          <Field label="Minimum" htmlFor="min" error={e.minSelect} hint="0 = optional">
            <Input {...fieldAria("min", e.minSelect, true)} type="number" min={0} max={20} value={v.minSelect} onChange={(ev) => setV((s) => ({ ...s, minSelect: Number(ev.target.value) }))} />
          </Field>
          <Field label="Maximum" htmlFor="max" error={e.maxSelect}>
            <Input {...fieldAria("max", e.maxSelect)} type="number" min={1} max={20} value={v.maxSelect} onChange={(ev) => setV((s) => ({ ...s, maxSelect: Number(ev.target.value) }))} />
          </Field>
        </div>
      </Card>

      <Card title="Options">
        {e.options && <p role="alert" className="mb-3 text-sm text-danger">{e.options}</p>}
        <ol className="space-y-2">
          {v.options.map((o, i) => (
            <li key={o.key} className="grid grid-cols-[1fr_7rem_auto] items-start gap-2 sm:grid-cols-[1fr_8rem_auto_auto]">
              <div>
                <Input
                  aria-label={`Option ${i + 1} name`}
                  aria-invalid={e[`options.${i}.name`] ? true : undefined}
                  value={o.name}
                  maxLength={80}
                  onChange={(ev) => setOption(i, { name: ev.target.value })}
                  placeholder="e.g. Extra cheese"
                />
                {e[`options.${i}.name`] && <p role="alert" className="mt-1 text-sm text-danger">{e[`options.${i}.name`]}</p>}
              </div>
              <div>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-smoke">$</span>
                  <Input
                    aria-label={`Option ${i + 1} price change`}
                    aria-invalid={e[`options.${i}.price`] ? true : undefined}
                    inputMode="decimal"
                    value={o.price}
                    onChange={(ev) => setOption(i, { price: ev.target.value })}
                    className="tabular pl-7"
                  />
                </div>
                {e[`options.${i}.price`] && <p role="alert" className="mt-1 text-sm text-danger">{e[`options.${i}.price`]}</p>}
              </div>
              <div className="hidden pt-2 sm:block">
                <Switch checked={o.isAvailable} onChange={(x) => setOption(i, { isAvailable: x })} label={`${o.name || "Option"} available`} srOnlyLabel />
              </div>
              <div className="flex">
                <Button size="sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp className="size-4" />
                </Button>
                <Button size="sm" variant="ghost" aria-label="Move down" disabled={i === v.options.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown className="size-4" />
                </Button>
                <Button size="sm" variant="ghost" aria-label={`Remove ${o.name || "option"}`} onClick={() => setV((s) => ({ ...s, options: s.options.filter((_, j) => j !== i) }))}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </li>
          ))}
        </ol>
        <Button
          className="mt-3"
          size="sm"
          disabled={v.options.length >= 50}
          onClick={() => setV((s) => ({ ...s, options: [...s.options, { key: crypto.randomUUID(), name: "", price: "0.00", isAvailable: true }] }))}
        >
          Add option
        </Button>
        <p className="mt-3 text-xs text-smoke">Use a negative amount for a discount (e.g. -1.00 for “no cheese”). The toggle marks an option sold out.</p>
      </Card>

      {id && (
        <Button
          variant="danger"
          disabled={remove.pending}
          onClick={async () => {
            const yes = await confirm({
              title: `Delete “${saved.name}”?`,
              body: usedBy ? `It's attached to ${usedBy} item(s) and will be removed from them.` : "This can't be undone.",
              confirmLabel: "Delete group",
              destructive: true,
            });
            if (yes && (await remove.run(id)).ok) router.replace("/admin/menu/modifiers");
          }}
        >
          Delete group
        </Button>
      )}
    </form>
  );
}
