"use client";
import { useRouter } from "next/navigation";
import { useLive } from "./use-live";

/** Re-renders the current server page whenever its topic changes. */
export function LiveRefresh({ topic, isPrivate = false }: { topic: string; isPrivate?: boolean }) {
  const router = useRouter();
  useLive(topic, { private: isPrivate, onChange: () => router.refresh() });
  return null;
}
