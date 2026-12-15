"use client";
import { useRef, useState } from "react";
import type { PublicItem } from "@/server/public-menu";
import { ItemDialog } from "./item-dialog";

/** The item page's "Add to bag": opens the same configure sheet as the menu. */
export function AddItemButton({ item, timeZone }: { item: PublicItem; timeZone: string }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        disabled={!item.isAvailable}
        onClick={() => {
          setOpen(true);
          requestAnimationFrame(() => dialog.current?.showModal());
        }}
        className="inline-flex h-14 items-center bg-char px-8 text-lg font-medium text-cream hover:bg-ember disabled:bg-smoke"
      >
        {item.isAvailable ? "Add to bag" : "Sold out today"}
      </button>
      {open && <ItemDialog item={item} timeZone={timeZone} dialogRef={dialog} onClose={() => setOpen(false)} />}
    </>
  );
}
