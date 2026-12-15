export const control =
  "inline-flex items-center gap-1 text-xs group/reaction -my-1 min-h-11 min-w-11 cursor-pointer justify-center rounded-control px-2 focus-visible:outline-3 focus-visible:outline-focus focus-visible:outline-offset-2";
function clear(event: PointerEvent) {
  const node = event.currentTarget as HTMLElement;
  if (node.dataset.touchPressed === String(event.pointerId)) delete node.dataset.touchPressed;
}
export const touch = {
  onpointerdown(event: PointerEvent) {
    if (event.pointerType === "touch" && event.isPrimary)
      (event.currentTarget as HTMLElement).dataset.touchPressed = String(event.pointerId);
  },
  onpointerup: clear,
  onpointercancel: clear,
  onlostpointercapture: clear,
  onpointerleave: clear,
};
