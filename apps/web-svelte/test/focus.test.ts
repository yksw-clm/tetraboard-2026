import { test, expect } from "bun:test";
import {
  matchingFocus,
  mayDismiss,
  nextFocus,
  openingFocus,
} from "../src/lib/components/ui/focus.ts";
const items = [
  { value: "a", label: "A" },
  { value: "b", label: "B", disabled: true },
  { value: "c", label: "C" },
];
test("メニューを開くキーと選択中の項目で最初のフォーカスを決める", () => {
  expect(openingFocus(items, "Enter")).toBe(0);
  expect(openingFocus(items, "ArrowUp")).toBe(2);
  expect(openingFocus(items, "ArrowDown", "c")).toBe(2);
  expect(openingFocus(items, "Enter", "b")).toBe(0);
  expect(openingFocus([], "Enter")).toBeUndefined();
});
test("無効な項目を飛ばし、端で折り返す。タブは左右キーを使う", () => {
  expect(nextFocus(items, 0, "ArrowDown")).toBe(2);
  expect(nextFocus(items, 2, "ArrowDown")).toBe(0);
  expect(nextFocus(items, 0, "ArrowUp")).toBe(2);
  expect(nextFocus(items, 0, "ArrowRight", true)).toBe(2);
  expect(nextFocus(items, 2, "ArrowLeft", true)).toBe(0);
  expect(nextFocus(items, 2, "Home")).toBe(0);
  expect(nextFocus(items, 0, "End")).toBe(2);
  expect(nextFocus(items, 0, "Tab")).toBeUndefined();
  expect(
    nextFocus(
      items.map((i) => ({ ...i, disabled: true })),
      0,
      "ArrowDown",
    ),
  ).toBeUndefined();
});
test("ダイアログの Esc と背景クリックは処理中と閉じられない設定で無効にする", () => {
  expect(mayDismiss(false, true)).toBe(true);
  expect(mayDismiss(true, true)).toBe(false);
  expect(mayDismiss(false, false)).toBe(false);
});

test("文字入力では無効な候補を飛ばし、連続入力中は現在の候補も検索する", () => {
  expect(matchingFocus(items, 2, "a")).toBe(0);
  expect(matchingFocus(items, 0, "b")).toBeUndefined();
  expect(
    matchingFocus(
      [
        { value: "1", label: "10分" },
        { value: "2", label: "15分" },
      ],
      0,
      "10",
    ),
  ).toBe(0);
});
