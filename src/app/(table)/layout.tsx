import type { Metadata } from "next";

/** Pages for guests with a table: no public navigation, no pickup bag. The URL is an access token, so it's never indexed or leaked as a referrer. */
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function TableLayout({ children }: LayoutProps<"/">) {
  return <div className="min-h-dvh bg-bone">{children}</div>;
}
