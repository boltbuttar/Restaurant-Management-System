import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { WakeLock } from "@/components/ops/wake-lock";
import type { PickupBoard } from "@/domain/kitchen";
import { createPublicClient } from "@/lib/supabase/public";
import { getStaff } from "@/server/auth";
import { getPublicMenu } from "@/server/public-menu";
import { BoardView } from "./board-view";

export const metadata: Metadata = { title: "Pickup board", robots: { index: false, follow: false } };

/** Public on purpose: a TV needs no sign-in, and it shows order numbers only. */
export default function BoardPage() {
  return (
    <>
      <Suspense fallback={<div aria-busy="true" aria-label="Loading" className="min-h-dvh bg-char" />}>
        <Board />
      </Suspense>
      <WakeLock />
    </>
  );
}

async function Board() {
  await connection(); // always current
  const menu = await getPublicMenu();
  if (!menu) return <p className="flex min-h-dvh items-center justify-center bg-char text-cream">The board isn&apos;t connected to its database yet.</p>;
  const [{ data, error }, staff] = await Promise.all([
    createPublicClient().rpc("get_pickup_board", { p_location: menu.location.id }),
    // Only to offer signed-in staff a way back; the board itself needs no sign-in.
    getStaff().catch(() => null),
  ]);
  if (error) throw error;
  return <BoardView initial={data as unknown as PickupBoard} locationId={menu.location.id} name={menu.location.name} staff={staff !== null} />;
}
