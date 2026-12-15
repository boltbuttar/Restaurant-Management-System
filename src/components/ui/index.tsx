/**
 * Admin UI primitives. Small on purpose: Tailwind + native elements, so
 * they're accessible by default (real <button>, <label>, <input>).
 */
import { clsx, type ClassValue } from "clsx";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export const cn = (...v: ClassValue[]) => clsx(v);

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------
type Variant = "primary" | "secondary" | "ghost" | "danger";
const variants: Record<Variant, string> = {
  primary: "bg-char text-paper hover:bg-char/90 disabled:bg-char/40",
  secondary: "bg-paper text-char border border-char/70 hover:bg-mist disabled:text-smoke",
  ghost: "text-char hover:bg-char/5 disabled:text-smoke",
  danger: "bg-paper text-danger border border-line hover:bg-danger/5 disabled:opacity-50",
};
const sizes = { sm: "h-8 px-3 text-sm", md: "h-10 px-4 text-sm" };

export function buttonClass(variant: Variant = "secondary", size: keyof typeof sizes = "md") {
  return cn(
    "inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed",
    variants[variant],
    sizes[size],
  );
}

export function Button({
  variant = "secondary",
  size = "md",
  className,
  type = "button",
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: keyof typeof sizes }) {
  return <button type={type} className={cn(buttonClass(variant, size), className)} {...props} />;
}

export function ButtonLink({
  variant = "secondary",
  size = "md",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: keyof typeof sizes }) {
  return <Link className={cn(buttonClass(variant, size), className)} {...props} />;
}

// ---------------------------------------------------------------------------
// Form fields
// ---------------------------------------------------------------------------
const control =
  "rounded-lg border border-ash bg-paper px-3 text-sm text-char placeholder:text-smoke/70 " +
  "focus:border-char focus:outline-none focus-visible:outline-2 focus-visible:outline-ember " +
  "aria-[invalid=true]:border-danger disabled:bg-mist";

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
  className,
}: {
  label: ReactNode;
  htmlFor: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-sm font-medium text-char">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${htmlFor}-hint`} className="text-sm text-smoke">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** aria wiring for an input inside <Field>: invalid state + describedby. */
export const fieldAria = (id: string, error?: string, hint?: boolean) => ({
  id,
  "aria-invalid": error ? true : undefined,
  "aria-describedby": error ? `${id}-error` : hint ? `${id}-hint` : undefined,
});

/** Fields fill their row unless the caller sets a width. */
const width = (className?: string) => !/(^|\s)w-/.test(className ?? "") && "w-full";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(control, width(className), "h-10", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(control, width(className), "min-h-24 py-2", className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn(control, width(className), "h-10 pr-8", className)} {...props} />;
}

export function Checkbox({ label, className, ...props }: ComponentProps<"input"> & { label: ReactNode }) {
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-2 text-sm", className)}>
      <input type="checkbox" className="size-4 accent-ember" {...props} />
      {label}
    </label>
  );
}

/** Accessible on/off switch (role="switch"). */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  srOnlyLabel,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
  srOnlyLabel?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group inline-flex items-center gap-2 text-left text-sm disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors",
          checked ? "bg-ok" : "bg-ash",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 size-4 rounded-full bg-paper shadow transition-transform",
            checked ? "translate-x-4.5" : "translate-x-0.5",
          )}
        />
      </span>
      <span className={srOnlyLabel ? "sr-only" : undefined}>{label}</span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Layout + display
// ---------------------------------------------------------------------------
export function PageHeader({
  title,
  description,
  actions,
  back,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-1 inline-block text-sm text-smoke hover:text-char">
            ← {back.label}
          </Link>
        )}
        <h1 className="font-display text-4xl leading-tight tracking-tight break-words sm:text-5xl">{title}</h1>
        {description && <p className="mt-2 text-smoke">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Card({ title, children, className, actions }: { title?: ReactNode; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={cn("bg-paper shadow-paper", className)}>
      {title && (
        <div className="flex items-center justify-between gap-2 px-6 pt-5">
          <h2 className="font-display text-2xl">{title}</h2>
          {actions}
        </div>
      )}
      <div className={title ? "px-6 pt-4 pb-6" : "p-6"}>{children}</div>
    </section>
  );
}

type Tone = "neutral" | "ok" | "warn" | "danger" | "accent";
const tones: Record<Tone, string> = {
  neutral: "bg-char/5 text-smoke",
  ok: "bg-ok/10 text-ok",
  warn: "bg-warn/10 text-warn",
  danger: "bg-danger/10 text-danger",
  accent: "bg-ember/10 text-ember",
};
export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cn("inline-flex items-center px-2 py-0.5 text-xs font-medium", tones[tone])}>{children}</span>;
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-ash bg-paper px-6 py-12 text-center">
      <p className="font-medium">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-sm text-smoke">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/**
 * Shopify-style contextual save bar: appears when a form has unsaved changes.
 * Fixed at the bottom on small screens, sticky top otherwise.
 */
export function SaveBar({
  visible,
  saving,
  onDiscard,
  saveLabel = "Save",
  form,
}: {
  visible: boolean;
  saving: boolean;
  onDiscard: () => void;
  saveLabel?: string;
  form?: string;
}) {
  if (!visible) return null;
  return (
    <div
      role="region"
      aria-label="Unsaved changes"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-char bg-char text-paper md:sticky md:top-0 md:mb-6 md:rounded-xl md:border"
    >
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
        <p className="text-sm font-medium">Unsaved changes</p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onDiscard}
            disabled={saving}
            className="h-9 rounded-lg px-3 text-sm text-paper/80 hover:bg-paper/10"
          >
            Discard
          </button>
          <button
            type="submit"
            form={form}
            disabled={saving}
            className="h-9 rounded-lg bg-ember px-4 text-sm font-medium text-paper hover:bg-ember-dark disabled:opacity-60"
          >
            {saving ? "Saving…" : saveLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
