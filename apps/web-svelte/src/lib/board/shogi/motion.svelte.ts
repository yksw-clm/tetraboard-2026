import { browserSettings } from "../../client/browserSettings.ts";
import type { Position, Side } from "@tetraboard/shogi-ui/types";

export type BoardMotionContext = { scope: string; moveNumber: number };
type Frame = {
  context?: BoardMotionContext | null;
  orientation: Side;
  cells: (string | null)[][];
  destination?: Position;
  optimistic: boolean;
};

const landing = [
  { transform: "translateY(-8%) scale(1.08)", offset: 0 },
  { transform: "translateY(0) scale(0.98)", offset: 0.4 },
  { transform: "translateY(0) scale(1)", offset: 1 },
];

export function boardMotion(board: () => HTMLDivElement | undefined, frame: () => Frame) {
  let enabled = $state(browserSettings.getSnapshot().boardAnimationsEnabled);
  let previous: (Frame & { enabled: boolean }) | undefined;
  let animation: Animation | undefined;
  function cancel() {
    animation?.cancel();
    animation = undefined;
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
    const current = board()
      ?.querySelector(`[data-board-piece="${x},${y}"]`)
      ?.animate?.(landing, { duration: 150, easing: "linear" });
    animation = current;
    if (current)
      current.onfinish = current.oncancel = () => {
        if (animation === current) animation = undefined;
      };
  });
}
