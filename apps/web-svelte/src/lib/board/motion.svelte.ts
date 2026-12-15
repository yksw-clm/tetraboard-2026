import { browserSettings } from "../client/browserSettings.ts";

export type BoardMotionContext = { scope: string; moveNumber: number };
type Frame = {
  context?: BoardMotionContext | null;
  orientation: string | number;
  cells: readonly (readonly (string | null)[])[];
  destination?: { x: number; y: number } | null;
  flip?: boolean;
  optimistic?: boolean;
};

const landing = [
  { transform: "translateY(-8%) scale(1.08)", offset: 0 },
  { transform: "translateY(0) scale(0.98)", offset: 0.4 },
  { transform: "translateY(0) scale(1)", offset: 1 },
];

function flipFrames(from: string, to: string): Keyframe[] {
  return [
    { transform: "scaleX(1)", backgroundImage: `var(--stone-${from})`, offset: 0 },
    { transform: "scaleX(0.03)", backgroundImage: `var(--stone-${from})`, offset: 0.49 },
    { transform: "scaleX(0.03)", backgroundImage: `var(--stone-${to})`, offset: 0.51 },
    { transform: "scaleX(1)", backgroundImage: `var(--stone-${to})`, offset: 1 },
  ];
}

export function boardMotion(board: () => HTMLDivElement | undefined, frame: () => Frame) {
  let enabled = $state(browserSettings.getSnapshot().boardAnimationsEnabled);
  let previous: (Frame & { enabled: boolean }) | undefined;
  const animations = new Set<Animation>();
  function cancel() {
    for (const animation of animations) animation.cancel();
    animations.clear();
  }
  function animate(x: number, y: number, frames: Keyframe[], options: KeyframeAnimationOptions) {
    const current = board()
      ?.querySelector(`[data-board-piece="${x},${y}"]`)
      ?.animate?.(frames, options);
    if (!current) return;
    animations.add(current);
    current.onfinish = current.oncancel = () => animations.delete(current);
  }
  $effect(() => {
    const unsubscribe = browserSettings.subscribe(() => {
      enabled = browserSettings.getSnapshot().boardAnimationsEnabled;
    });
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    function reset() {
      cancel();
      previous = undefined;
    }
    media.addEventListener("change", reset);
    document.addEventListener("visibilitychange", reset);
    return () => {
      unsubscribe();
      media.removeEventListener("change", reset);
      document.removeEventListener("visibilitychange", reset);
      reset();
    };
  });
  $effect(() => {
    const before = previous;
    const after = frame();
    previous = { ...after, enabled };
    const sameView =
      before &&
      before.context?.scope === after.context?.scope &&
      before.orientation === after.orientation;
    if (
      sameView &&
      before.enabled === enabled &&
      before.cells.every((row, y) => row.every((cell, x) => cell === after.cells[y]?.[x]))
    )
      return;
    cancel();
    if (
      !sameView ||
      !enabled ||
      !before.enabled ||
      !before.context ||
      !after.context ||
      !after.destination ||
      document.visibilityState === "hidden" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const step = after.context.moveNumber - before.context.moveNumber;
    if (step !== 1 && !(step === 0 && after.optimistic)) return;
    const { x, y } = after.destination;
    const placed = after.cells[y]?.[x];
    if (!placed || before.cells[y]?.[x] === placed) return;
    animate(x, y, landing, { duration: 150, easing: "linear" });
    if (after.flip) {
      after.cells.forEach((row, cy) =>
        row.forEach((to, cx) => {
          const from = before.cells[cy]?.[cx];
          if (from && to && from !== to)
            animate(cx, cy, flipFrames(from, to), { duration: 220, easing: "ease-in-out" });
        }),
      );
    }
  });
}
