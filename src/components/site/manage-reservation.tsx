"use client";
/** Change or cancel a booking from the guest's private link. */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { localDateKey } from "@/domain/hours";
import { cancelReservation, changeReservation } from "@/server/actions/reserve";
import { SlotPicker, type BookingConfig, type Choice } from "./slot-picker";

const pill = "inline-flex h-12 items-center justify-center rounded-full px-6 font-medium disabled:opacity-60";
const outline = `${pill} border border-char hover:bg-char hover:text-bone`;

export function ManageReservation({
  token,
  reservation: r,
  config,
  canChange,
}: {
  token: string;
  reservation: { party: number; at: string; notes: string; table: string | null };
  config: BookingConfig;
  canChange: boolean;
}) {
  const router = useRouter();
  const initial: Choice = { party: r.party, date: localDateKey(new Date(r.at), config.timeZone), at: r.at };
  const [mode, setMode] = useState<"view" | "change" | "cancel">("view");
  const [choice, setChoice] = useState(initial);
  const [notes, setNotes] = useState(r.notes);
  const [error, setError] = useState<string | null>(null);
  const [slotError, setSlotError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  function open(m: typeof mode) {
    setMode(m);
    setError(null);
    setSlotError(undefined);
    setSaved(false);
    if (m === "change") {
      setChoice(initial);
      setNotes(r.notes);
    }
  }

  function run(action: () => ReturnType<typeof cancelReservation>, done: () => void) {
    startTransition(async () => {
      const res = await action().catch(() => null);
      if (res?.ok) {
        done();
        router.refresh();
        return;
      }
      setSlotError(res?.fieldErrors?.at);
      setError(res?.fieldErrors?.at ? null : (res?.error ?? "Check your connection and try again."));
    });
  }

  if (mode === "change") {
    return (
      <form
        className="mt-10 space-y-8 border-t border-ash pt-8"
        onSubmit={(e) => {
          e.preventDefault();
          const at = choice.at;
          if (!at) return setSlotError("Choose a time first.");
          run(() => changeReservation(token, { party: choice.party, at, notes }), () => {
            setMode("view");
            setSaved(true);
          });
        }}
      >
        <SlotPicker config={config} value={choice} token={token} error={slotError} onChange={(c) => { setChoice(c); setSlotError(undefined); }} />
        {r.table && <p className="rounded-xl bg-paper p-4 text-sm">You chose table {r.table}. We keep it if it fits your new time and party. If not, we give you another table and show it here.</p>}
        <div>
          <label htmlFor="notes" className="font-display text-2xl">Note for us</label>
          <input id="notes" className="mt-3 block h-12 w-full rounded-xl border border-ash bg-paper px-4" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {error && <p role="alert" className="text-danger">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={pending} className={`${pill} bg-ember text-white hover:bg-ember-dark`}>{pending ? "Saving…" : "Save changes"}</button>
          <button type="button" disabled={pending} onClick={() => open("view")} className={outline}>Keep it as it was</button>
        </div>
      </form>
    );
  }

  return (
    <div className="mt-8">
      <p role="status" className="text-ok">{saved ? "Your changes are saved." : ""}</p>
      {mode === "cancel" ? (
        <div className="mt-4">
          <p className="text-lg">Cancel this reservation? Someone else may take the table.</p>
          {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" disabled={pending} onClick={() => run(() => cancelReservation(token), () => setMode("view"))} className={`${pill} bg-danger text-white`}>
              {pending ? "Cancelling…" : "Yes, cancel it"}
            </button>
            <button type="button" disabled={pending} autoFocus onClick={() => open("view")} className={outline}>Keep my table</button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-3">
          {canChange && <button type="button" onClick={() => open("change")} className={outline}>Change</button>}
          <button type="button" onClick={() => open("cancel")} className={`${pill} text-danger underline-offset-4 hover:underline`}>Cancel reservation</button>
        </div>
      )}
    </div>
  );
}
