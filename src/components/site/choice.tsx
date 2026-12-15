import { cn } from "@/components/ui";

/** A radio button that looks like a pill. */
export function Choice({ name, checked, disabled, onChange, small, children }: { name: string; checked: boolean; disabled?: boolean; onChange: () => void; small?: boolean; children: React.ReactNode }) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-full border px-5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ember",
        small ? "h-10 text-sm" : "h-12",
        checked ? "border-char bg-char text-bone" : "border-ash bg-paper hover:border-char",
        disabled && "cursor-not-allowed opacity-40",
      )}
    >
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} className="sr-only" />
      {children}
    </label>
  );
}
