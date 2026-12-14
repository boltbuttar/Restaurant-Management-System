"use client";
/**
 * GSAP motion layer for the public site (docs/02-design-direction.md §6).
 * - GSAP is loaded with a dynamic import after hydration, so it never blocks
 *   first paint and isn't in the admin bundle.
 * - Everything runs inside gsap.matchMedia("(prefers-reduced-motion: no-preference)"):
 *   with reduced motion, nothing animates and content stays in its final state.
 * - Only transform/opacity are animated; text is real server HTML.
 */
import { useEffect, useRef, type ReactNode } from "react";

const MOTION_OK = "(prefers-reduced-motion: no-preference)";

/**
 * Wraps a page section. Children opt in with data attributes:
 *   data-split  headline revealed line by line (masked)
 *   data-rise   fades up on load (staggered)
 *   data-reveal fades up when scrolled into view
 *   data-parallax gentle scroll parallax (yPercent)
 */
export function Motion({ children, className }: { children: ReactNode; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let revert: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      const [{ gsap }, { ScrollTrigger }, { SplitText }] = await Promise.all([
        import("gsap"),
        import("gsap/ScrollTrigger"),
        import("gsap/SplitText"),
      ]);
      if (cancelled || !root.current) return;
      gsap.registerPlugin(ScrollTrigger, SplitText);
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const el = root.current!;
        el.querySelectorAll<HTMLElement>("[data-split]").forEach((h) => {
          SplitText.create(h, {
            type: "lines",
            mask: "lines",
            autoSplit: true,
            onSplit: (self) => gsap.from(self.lines, { yPercent: 110, duration: 0.9, ease: "expo.out", stagger: 0.08 }),
          });
        });
        const rise = el.querySelectorAll("[data-rise]");
        if (rise.length) gsap.from(rise, { y: 24, autoAlpha: 0, duration: 0.8, ease: "power3.out", stagger: 0.08, delay: 0.25 });
        ScrollTrigger.batch(el.querySelectorAll("[data-reveal]"), {
          start: "top 88%",
          once: true,
          onEnter: (batch) => gsap.from(batch, { y: 32, autoAlpha: 0, duration: 0.7, ease: "power3.out", stagger: 0.06 }),
        });
        el.querySelectorAll<HTMLElement>("[data-parallax]").forEach((p) => {
          gsap.fromTo(p, { yPercent: -6 }, { yPercent: 6, ease: "none", scrollTrigger: { trigger: p, scrub: true } });
        });
      });
      revert = () => mm.revert();
    })();
    return () => {
      cancelled = true;
      revert?.();
    };
  }, []);
  return (
    <div ref={root} className={className}>
      {children}
    </div>
  );
}

/** Add-to-bag feedback: a small ember dot arcs to the bag button, which bounces. */
export async function flyToBag(from: HTMLElement | null) {
  const target = document.getElementById("bag-button");
  if (!from || !target || !window.matchMedia(MOTION_OK).matches) return;
  const { gsap } = await import("gsap");
  const a = from.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const dot = document.createElement("div");
  dot.setAttribute("aria-hidden", "true");
  dot.style.cssText = `position:fixed;z-index:100;left:${a.left + a.width / 2 - 8}px;top:${a.top + a.height / 2 - 8}px;width:16px;height:16px;border-radius:999px;background:var(--color-ember);pointer-events:none`;
  document.body.appendChild(dot);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const tl = gsap.timeline({ onComplete: () => dot.remove() });
  tl.to(dot, { x: dx, duration: 0.45, ease: "power1.inOut" }, 0)
    .to(dot, { y: dy, duration: 0.45, ease: "back.in(1.6)" }, 0)
    .to(dot, { scale: 0.4, autoAlpha: 0, duration: 0.15 }, 0.35)
    .fromTo(target, { scale: 1 }, { scale: 1.15, duration: 0.12, yoyo: true, repeat: 1, ease: "power2.out" }, 0.42);
}
