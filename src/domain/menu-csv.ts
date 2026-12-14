/**
 * Menu CSV import/export.
 *
 * Format: one row per item. Lists (allergens, dietary_tags) are separated by
 * "|". Prices are dollars ("14.99"). Modifiers/combos are NOT in the CSV:
 * they're relational and edited in the admin UI.
 *
 * Import is two-step: parse + validate here (dry run shown to the user), then
 * the validated rows go to the `import_menu_items` RPC in one transaction.
 */
import Papa from "papaparse";
import { z } from "zod";
import { ALLERGENS, DIETARY_TAGS, PREP_STATIONS } from "./menu-tags";
import { centsToDecimalString, parseDollarsToCents } from "./money";
import { SLUG_PATTERN, slugify } from "./slug";

export const CSV_COLUMNS = [
  "category",
  "name",
  "slug",
  "description",
  "price",
  "available",
  "allergens",
  "dietary_tags",
  "calories",
  "tax_exempt",
  "prep_station",
  "sort",
] as const;

export const MAX_IMPORT_ROWS = 1000;
export const MAX_IMPORT_BYTES = 1_000_000;

export type ExportItem = {
  category: string;
  name: string;
  slug: string;
  description: string | null;
  priceCents: number;
  isAvailable: boolean;
  allergens: string[];
  dietaryTags: string[];
  calories: number | null;
  taxExempt: boolean;
  prepStation: string;
  sort: number;
};

/**
 * Spreadsheet apps execute cells that start with = + - @ (and tab/CR) as
 * formulas ("CSV injection"). Prefix those with a single quote.
 */
export function neutralizeCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export function exportMenuCsv(items: ExportItem[]): string {
  const rows = items.map((i) => [
    i.category,
    i.name,
    i.slug,
    i.description ?? "",
    centsToDecimalString(i.priceCents),
    i.isAvailable ? "yes" : "no",
    i.allergens.join("|"),
    i.dietaryTags.join("|"),
    i.calories == null ? "" : String(i.calories),
    i.taxExempt ? "yes" : "no",
    i.prepStation,
    String(i.sort),
  ]);
  // price is numeric-safe ("-1.00" never occurs: prices are >= 0)
  return Papa.unparse({
    fields: [...CSV_COLUMNS],
    data: rows.map((r) => r.map((cell, idx) => (CSV_COLUMNS[idx] === "price" ? cell : neutralizeCell(cell)))),
  });
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

const yesNo = (fallback: boolean) =>
  z
    .string()
    .trim()
    .toLowerCase()
    .transform((v, ctx) => {
      if (v === "") return fallback;
      if (["yes", "y", "true", "1"].includes(v)) return true;
      if (["no", "n", "false", "0"].includes(v)) return false;
      ctx.addIssue({ code: "custom", message: `expected yes/no, got "${v}"` });
      return z.NEVER;
    });

const tagList = <T extends readonly string[]>(allowed: T, label: string) =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      const tags = v === "" ? [] : v.split("|").map((t) => t.trim().toLowerCase().replace(/[\s-]+/g, "_"));
      const bad = tags.filter((t) => !allowed.includes(t));
      if (bad.length) {
        ctx.addIssue({ code: "custom", message: `unknown ${label}: ${bad.join(", ")}` });
        return z.NEVER;
      }
      return [...new Set(tags)];
    });

/** Undo neutralizeCell so an export -> import round trip is lossless. */
const unquote = (v: string) => (/^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v);

const rowSchema = z.object({
  category: z.string().trim().transform(unquote).pipe(z.string().min(1, "category is required").max(80)),
  name: z.string().trim().transform(unquote).pipe(z.string().min(1, "name is required").max(120)),
  slug: z.string().trim().default(""),
  description: z.string().trim().transform(unquote).pipe(z.string().max(1000)).default(""),
  price: z.string().transform((v, ctx) => {
    const cents = parseDollarsToCents(v);
    if (cents == null || cents < 0 || cents > 1_000_000) {
      ctx.addIssue({ code: "custom", message: `invalid price "${v}"` });
      return z.NEVER;
    }
    return cents;
  }),
  available: yesNo(true).default(true),
  allergens: tagList(ALLERGENS, "allergen").default([]),
  dietary_tags: tagList(DIETARY_TAGS, "dietary tag").default([]),
  calories: z
    .string()
    .trim()
    .default("")
    .transform((v, ctx) => {
      if (v === "") return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 10000) {
        ctx.addIssue({ code: "custom", message: `invalid calories "${v}"` });
        return z.NEVER;
      }
      return n;
    }),
  tax_exempt: yesNo(false).default(false),
  prep_station: z
    .string()
    .trim()
    .toLowerCase()
    .default("kitchen")
    .transform((v) => v || "kitchen")
    .pipe(z.enum(PREP_STATIONS)),
  sort: z
    .string()
    .trim()
    .default("")
    .transform((v, ctx) => {
      if (v === "") return null;
      const n = Number(v);
      if (!Number.isInteger(n)) {
        ctx.addIssue({ code: "custom", message: `invalid sort "${v}"` });
        return z.NEVER;
      }
      return n;
    }),
});

/** Shape sent to the `import_menu_items` RPC (snake_case, matches SQL). */
export type ImportRow = {
  category: string;
  category_slug: string;
  name: string;
  slug: string;
  description: string;
  price_cents: number;
  is_available: boolean;
  allergens: string[];
  dietary_tags: string[];
  calories: number | null;
  tax_exempt: boolean;
  prep_station: string;
  sort: number | null;
};

export type ImportIssue = { line: number; message: string };
export type ImportPreview = {
  rows: ImportRow[];
  errors: ImportIssue[];
  creates: number;
  updates: number;
  newCategories: string[];
};

/**
 * Parse and validate CSV text. `line` numbers are 1-based spreadsheet rows
 * (header = line 1). Returns every problem at once, not just the first.
 */
export function parseMenuCsv(
  text: string,
  existing: { itemSlugs: Iterable<string>; categoryNames: Iterable<string> },
): ImportPreview {
  const errors: ImportIssue[] = [];
  if (text.length > MAX_IMPORT_BYTES) {
    return { rows: [], errors: [{ line: 0, message: "File is larger than 1 MB" }], creates: 0, updates: 0, newCategories: [] };
  }

  const parsed = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ""), {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  for (const e of parsed.errors) errors.push({ line: (e.row ?? 0) + 2, message: e.message });

  const headers = parsed.meta.fields ?? [];
  for (const required of ["category", "name", "price"]) {
    if (!headers.includes(required)) errors.push({ line: 1, message: `missing required column "${required}"` });
  }
  const unknown = headers.filter((h) => !(CSV_COLUMNS as readonly string[]).includes(h));
  if (unknown.length) errors.push({ line: 1, message: `unknown column(s): ${unknown.join(", ")}` });
  if (errors.some((e) => e.line === 1)) return { rows: [], errors, creates: 0, updates: 0, newCategories: [] };

  if (parsed.data.length > MAX_IMPORT_ROWS) {
    errors.push({ line: 0, message: `too many rows (max ${MAX_IMPORT_ROWS})` });
    return { rows: [], errors, creates: 0, updates: 0, newCategories: [] };
  }

  const rows: ImportRow[] = [];
  const slugLines = new Map<string, number>();
  parsed.data.forEach((raw, idx) => {
    const line = idx + 2;
    const result = rowSchema.safeParse(raw);
    if (!result.success) {
      for (const issue of result.error.issues) {
        errors.push({ line, message: `${issue.path.join(".") || "row"}: ${issue.message}` });
      }
      return;
    }
    const r = result.data;
    const slug = r.slug ? r.slug.toLowerCase() : slugify(r.name, 120);
    if (!SLUG_PATTERN.test(slug)) {
      errors.push({ line, message: `slug: invalid "${slug}" (use lowercase letters, numbers and dashes)` });
      return;
    }
    const dup = slugLines.get(slug);
    if (dup) {
      errors.push({ line, message: `slug: "${slug}" also used on line ${dup}` });
      return;
    }
    slugLines.set(slug, line);
    rows.push({
      category: r.category,
      category_slug: slugify(r.category),
      name: r.name,
      slug,
      description: r.description,
      price_cents: r.price,
      is_available: r.available,
      allergens: r.allergens,
      dietary_tags: r.dietary_tags,
      calories: r.calories,
      tax_exempt: r.tax_exempt,
      prep_station: r.prep_station,
      sort: r.sort,
    });
  });

  const existingSlugs = new Set(existing.itemSlugs);
  const existingCats = new Set([...existing.categoryNames].map((c) => c.toLowerCase()));
  const newCategories = [...new Set(rows.map((r) => r.category).filter((c) => !existingCats.has(c.toLowerCase())))];
  const updates = rows.filter((r) => existingSlugs.has(r.slug)).length;

  return { rows, errors, creates: rows.length - updates, updates, newCategories };
}
