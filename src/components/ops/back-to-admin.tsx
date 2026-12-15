import { ArrowLeft } from "lucide-react";
import Link from "next/link";

/** The way out of the full-screen kitchen and pickup screens. */
export function BackToAdmin() {
  return (
    <Link href="/admin" className="inline-flex h-12 items-center gap-2 rounded-full border border-bone/25 px-5 hover:bg-bone/10">
      <ArrowLeft className="size-5" aria-hidden /> Back<span className="sr-only"> to admin</span>
    </Link>
  );
}
