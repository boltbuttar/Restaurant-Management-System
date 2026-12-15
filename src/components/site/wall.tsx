"use client";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Shade } from "@/components/shade";
import { cn } from "@/components/ui";
import { localClock } from "@/domain/schedule";

const LIGHTS = [["afternoon", "Afternoon"], ["evening", "Evening"]] as const;
type Light = (typeof LIGHTS)[number][0];

const never = () => () => {};

/**
 * The home page's opening: a plaster wall with leaf shadows. The light follows
 * the restaurant's clock (evening from 5 PM) until the guest picks one. The
 * server always renders the afternoon, so the page stays static.
 * While the wall is under the header, <html data-wall> makes the header
 * transparent (globals.css).
 */
export function Wall({ timeZone, children, plates }: { timeZone: string; children: ReactNode; plates: ReactNode }) {
  const root = useRef<HTMLElement>(null);
  const [picked, setPicked] = useState<Light | null>(null);
  const now = useSyncExternalStore<Light>(never, () => lightAt(new Date(), timeZone), () => "afternoon");
  const light = picked ?? now;

  useEffect(() => {
    const html = document.documentElement;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) html.dataset.wall = light;
      else delete html.dataset.wall;
    }, { rootMargin: "0px 0px -100% 0px", threshold: 0 });
    io.observe(root.current!);
    return () => {
      io.disconnect();
      delete html.dataset.wall;
    };
  }, [light]);

  return (
    <section ref={root} data-light={light} className="wall relative -mt-20 overflow-hidden pt-20">
      <div aria-hidden className="wall-evening absolute inset-0" />
      <div aria-hidden className="wall-beam absolute -top-[14%] left-[24%] h-[128%] w-[62%]" />
      <div aria-hidden className="wall-grain absolute inset-0" />
      <div className="relative mx-auto flex max-w-[88rem] flex-wrap items-center gap-x-[3%] gap-y-12 px-5 pt-10 pb-20 sm:px-[5%] lg:min-h-[46rem]">
        <div className="relative z-10 min-w-0 flex-[1_1_24rem]">
          {children}
          <div role="group" aria-label="Light on this page" className="mt-10 flex gap-7">
            {LIGHTS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={light === key} onClick={() => setPicked(key)}
                className="h-12 border-b-2 border-transparent aria-pressed:border-current">
                {label}
              </button>
            ))}
          </div>
        </div>
        {plates}
      </div>
      <Shade className="wall-shade -top-[9%] left-[30%] w-[72%]" />
      <Shade branch="b" blur={11} className="wall-shade top-[34%] -left-[12%] w-[46%]" />
    </section>
  );
}

function lightAt(at: Date, timeZone: string): Light {
  const { minutes } = localClock(at, timeZone);
  return minutes >= 17 * 60 || minutes < 5 * 60 ? "evening" : "afternoon";
}

/** Up to three dishes on round plates: one large, two beside it. */
export function Plates({ children }: { children: ReactNode }) {
  return <div className="relative aspect-[1/1.04] min-w-0 flex-[1_1_20rem] sm:flex-[1_1_28rem]">{children}</div>;
}

export function Plate({ place, children }: { place: "main" | "above" | "below"; children: ReactNode }) {
  return (
    <div className={cn("plate absolute aspect-square bg-paper", { main: "top-[10%] left-[14%] w-[72%]", above: "-top-[3%] right-0 w-[27%]", below: "-bottom-[1%] left-0 w-[36%]" }[place])}>
      {children}
    </div>
  );
}
