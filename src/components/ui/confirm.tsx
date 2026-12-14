"use client";
/**
 * Promise-based confirm dialog on top of native <dialog> (focus trap, Esc,
 * and inert background come from the browser).
 *   const ok = await confirm({ title: "Delete item?", destructive: true })
 */
import { createContext, use, useCallback, useRef, useState, type ReactNode } from "react";
import { Button } from "./index";

type Options = { title: string; body?: ReactNode; confirmLabel?: string; destructive?: boolean };
const Ctx = createContext<((o: Options) => Promise<boolean>) | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const resolver = useRef<(v: boolean) => void>(undefined);
  const [opts, setOpts] = useState<Options | null>(null);

  const confirm = useCallback((o: Options) => {
    setOpts(o);
    // open after the content renders
    queueMicrotask(() => ref.current?.showModal());
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (v: boolean) => {
    ref.current?.close();
    resolver.current?.(v);
    resolver.current = undefined;
  };

  return (
    <Ctx value={confirm}>
      {children}
      <dialog
        ref={ref}
        onCancel={() => close(false)}
        aria-labelledby="confirm-title"
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-line bg-paper p-0 text-char shadow-xl backdrop:bg-char/40"
      >
        {opts && (
          <div className="p-6">
            <h2 id="confirm-title" className="text-lg font-semibold">
              {opts.title}
            </h2>
            {opts.body && <div className="mt-2 text-sm text-smoke">{opts.body}</div>}
            <div className="mt-6 flex justify-end gap-2">
              <Button onClick={() => close(false)} autoFocus>
                Cancel
              </Button>
              <Button variant={opts.destructive ? "danger" : "primary"} onClick={() => close(true)}>
                {opts.confirmLabel ?? "Confirm"}
              </Button>
            </div>
          </div>
        )}
      </dialog>
    </Ctx>
  );
}

export function useConfirm() {
  const c = use(Ctx);
  if (!c) throw new Error("useConfirm must be used inside <ConfirmProvider>");
  return c;
}
