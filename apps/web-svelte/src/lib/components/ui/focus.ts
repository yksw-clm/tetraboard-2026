export type Item = {
  value: string;
  label: string;
  accessibleLabel?: string;
  disabled?: boolean;
  keepOpen?: boolean;
};

// メニューは上下、横並びのタブは左右で移動する。無効な項目は飛ばす。
export function nextFocus(
  items: readonly Item[],
  current: number,
  key: string,
  horizontal = false,
) {
  const forward = horizontal ? "ArrowRight" : "ArrowDown";
  const backward = horizontal ? "ArrowLeft" : "ArrowUp";
  if (![forward, backward, "Home", "End"].includes(key)) return undefined;
  const step = key === backward || key === "End" ? -1 : 1;
  let index = key === "Home" ? -1 : key === "End" ? items.length : current;
  for (let i = 0; i < items.length; i++) {
    index = (index + step + items.length) % items.length;
    if (!items[index]?.disabled) return index;
  }
  return undefined;
}

export function openingFocus(items: readonly Item[], key: string, selected?: string) {
  const index = items.findIndex((item) => !item.disabled && item.value === selected);
  return index >= 0 ? index : nextFocus(items, 0, key === "ArrowUp" ? "End" : "Home");
}

export function mayDismiss(busy: boolean, dismissible: boolean) {
  return dismissible && !busy;
}

// 項目の先頭の文字を入力すると、一致する有効な項目に移動する。
export function matchingFocus(items: readonly Item[], current: number, prefix: string) {
  const start = prefix.length === 1 ? current + 1 : current;
  for (let offset = 0; offset < items.length; offset++) {
    const index = (start + offset) % items.length;
    const item = items[index];
    if (
      item &&
      !item.disabled &&
      item.label.toLocaleLowerCase().startsWith(prefix.toLocaleLowerCase())
    )
      return index;
  }
  return undefined;
}
