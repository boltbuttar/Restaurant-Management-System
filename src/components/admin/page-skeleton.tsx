import { Suspense, type ReactNode } from "react";

/** Placeholder shown instantly while an admin page's request-time data streams in. */
export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="animate-pulse space-y-4">
      <div className="h-8 w-48 rounded bg-line" />
      <div className="h-4 w-72 rounded bg-line/70" />
      <div className="h-64 rounded-xl bg-line/60" />
    </div>
  );
}

/**
 * Wrap an async admin page so its request-time work (auth, database reads,
 * params) sits behind a Suspense boundary INSIDE the destination route.
 * With Cache Components this makes client navigations between admin pages
 * instant (skeleton first, data streams in). A loading.tsx would not be
 * enough here: it sits above the segment's layout, which sibling pages share.
 */
export function streamed<P extends object>(Page: (props: P) => Promise<ReactNode>) {
  function StreamedPage(props: P) {
    return (
      <Suspense fallback={<PageSkeleton />}>
        <Page {...props} />
      </Suspense>
    );
  }
  StreamedPage.displayName = `Streamed(${Page.name})`;
  return StreamedPage;
}
