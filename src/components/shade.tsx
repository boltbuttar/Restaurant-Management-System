import { cn } from "@/components/ui";

/** Leaves on a branch: x, y, angle, length. */
const BRANCHES = {
  a: [[4, 35, -18, 149], [42, 46, 84, 115], [80, 58, -17, 143], [116, 73, 87, 142], [151, 90, -19, 103], [185, 109, 96, 97], [218, 130, -22, 123], [251, 154, 90, 125], [282, 180, 2, 101], [313, 208, 109, 114], [343, 238, -3, 115], [373, 271, 107, 104], [402, 306, -1, 88], [431, 344, 104, 110], [459, 383, 20, 101]],
  b: [[4, 35, -25, 147], [42, 46, 94, 158], [80, 58, -20, 133], [116, 73, 88, 139], [151, 90, -7, 110], [185, 109, 102, 128], [218, 130, -11, 132], [251, 154, 101, 138], [282, 180, 4, 95], [313, 208, 101, 104], [343, 238, 10, 90], [373, 271, 109, 119], [402, 306, -1, 82], [431, 344, 116, 98], [459, 383, 10, 107]],
} as const;

/**
 * The shadow of an olive branch falling on the wall. Decorative, and behind
 * the content: place it with `className` inside a positioned, clipped parent.
 */
export function Shade({ branch = "a", blur = 7, className }: { branch?: keyof typeof BRANCHES; blur?: number; className?: string }) {
  return (
    <div aria-hidden className={cn("shade pointer-events-none absolute text-[#3a2a1c] opacity-25", branch === "b" && "shade-slow", className)}>
      <svg viewBox="-60 -60 640 560" className="block w-full overflow-visible" style={{ filter: `blur(${blur}px)` }}>
        <path d="M-20 30C180 70 330 190 470 400" fill="none" stroke="currentColor" strokeWidth="7" />
        {BRANCHES[branch].map(([x, y, turn, l]) => (
          <path key={x} fill="currentColor" transform={`translate(${x} ${y}) rotate(${turn})`}
            d={`M0 0C${l * 0.3} ${-l * 0.17} ${l * 0.75} ${-l * 0.15} ${l} 0C${l * 0.75} ${l * 0.13} ${l * 0.3} ${l * 0.15} 0 0z`} />
        ))}
      </svg>
    </div>
  );
}
