"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import { useAction } from "@/components/ui/use-action";
import { MAX_IMPORT_BYTES } from "@/domain/menu-csv";
import { importMenuCsv } from "@/server/actions/menu";

type Preview = Extract<Awaited<ReturnType<typeof importMenuCsv>>, { ok: true }>["data"];

/** Two steps: upload -> server dry run (nothing written) -> confirm -> one transaction. */
export function ImportForm() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [localError, setLocalError] = useState<string>();
  const action = useAction(importMenuCsv);

  async function onFile(f: File | undefined) {
    setPreview(null);
    setLocalError(undefined);
    if (!f) return;
    if (f.size > MAX_IMPORT_BYTES) return setLocalError("That file is over 1 MB.");
    const text = await f.text();
    setFile({ name: f.name, text });
    const res = await action.run(text, false);
    if (res.ok) setPreview(res.data);
  }

  async function apply() {
    if (!file) return;
    const res = await action.run(file.text, true);
    if (res.ok && res.data.applied) {
      setPreview(null);
      setFile(null);
      if (input.current) input.current.value = "";
    }
  }

  const canApply = preview && preview.errors.length === 0 && preview.creates + preview.updates > 0;

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="csv" className="block text-sm font-medium">
          CSV file
        </label>
        <input
          ref={input}
          id="csv"
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => onFile(e.target.files?.[0])}
          className="mt-1.5 block w-full text-sm file:mr-3 file:h-9 file:rounded-lg file:border file:border-line file:bg-paper file:px-3 file:text-sm file:font-medium hover:file:bg-mist"
        />
      </div>
      {localError && <p role="alert" className="text-sm text-danger">{localError}</p>}
      {action.pending && !preview && <p className="text-sm text-smoke">Checking {file?.name}…</p>}

      {preview && (
        <div className="space-y-3 rounded-lg border border-line p-4" aria-live="polite">
          <p className="text-sm font-medium">Preview of {file?.name}. Nothing has been changed yet.</p>
          <ul className="text-sm">
            <li>{preview.creates} new item{preview.creates === 1 ? "" : "s"}</li>
            <li>{preview.updates} updated item{preview.updates === 1 ? "" : "s"}</li>
            {preview.newCategories.length > 0 && <li>New categories: {preview.newCategories.join(", ")}</li>}
          </ul>
          {preview.errors.length > 0 && (
            <div>
              <p className="text-sm font-medium text-danger">
                {preview.errors.length} problem{preview.errors.length === 1 ? "" : "s"} to fix before importing:
              </p>
              <ul className="mt-1 max-h-64 list-disc space-y-0.5 overflow-auto pl-5 text-sm text-danger">
                {preview.errors.slice(0, 100).map((e, i) => (
                  <li key={i}>{e.line > 0 ? `Row ${e.line}: ` : ""}{e.message}</li>
                ))}
              </ul>
            </div>
          )}
          <Button variant="primary" disabled={!canApply || action.pending} onClick={apply}>
            {action.pending ? "Importing…" : `Import ${preview.creates + preview.updates} items`}
          </Button>
        </div>
      )}
    </div>
  );
}
