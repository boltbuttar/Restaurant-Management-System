import { ViewTransition, type ReactNode } from "react";

/**
 * Page transitions on the public site: the old page fades out as the new one
 * rises in (globals.css). Uses the browser's View Transitions, so there is no
 * animation library involved; browsers without it, and reduced motion, just switch pages.
 */
export default function PageTransition({ children }: { children: ReactNode }) {
  return <ViewTransition enter="page-in" exit="page-out" default="none"><div>{children}</div></ViewTransition>;
}
