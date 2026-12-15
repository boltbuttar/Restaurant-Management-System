export function LiveDot({ live }: { live: boolean }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-sm text-cream/80">
      <span aria-hidden className={`size-2.5 rounded-full ${live ? "bg-green-400" : "bg-amber-400"}`} />
      {live ? "Live" : "Reconnecting…"}
    </span>
  );
}
