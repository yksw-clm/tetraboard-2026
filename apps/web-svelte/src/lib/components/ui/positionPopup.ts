// top layer の座標をビューポートに収める。表示側に高さが足りなければ反対側に開く。
export function positionPopup(
  trigger: HTMLElement,
  popup: HTMLElement,
  placement: "bottom" | "top" | "top-end" | "bottom-start" | "bottom-end",
) {
  const rect = trigger.getBoundingClientRect();
  popup.style.setProperty("--trigger-width", rect.width + "px");
  const gap = placement === "top-end" || placement === "bottom" ? 6 : 8;
  const below = window.innerHeight - rect.bottom - 8 - gap;
  const above = rect.top - 8 - gap;
  const top = placement.startsWith("top")
    ? above >= popup.scrollHeight || above >= below
    : below < popup.scrollHeight && above > below;
  popup.style.maxHeight = Math.max(0, top ? above : below) + "px";
  popup.style.top = (top ? rect.top - popup.offsetHeight - gap : rect.bottom + gap) + "px";
  const left =
    placement === "top" || placement === "bottom"
      ? rect.left + (rect.width - popup.offsetWidth) / 2
      : placement === "bottom-start"
        ? rect.left
        : rect.right - popup.offsetWidth;
  popup.style.left = Math.max(8, Math.min(left, window.innerWidth - popup.offsetWidth - 8)) + "px";
}
