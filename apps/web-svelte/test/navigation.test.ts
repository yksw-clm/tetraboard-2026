import { expect, test } from "bun:test";
import { headerVariant, isCurrentNavigation, siteNavigation } from "../src/lib/navigation.ts";

test("サイトのメニューはロビー・ゲーム一覧・大会・掲示板の順にする", () => {
  expect(siteNavigation.map((item) => item.label)).toEqual([
    "ロビー",
    "ゲーム一覧",
    "大会",
    "掲示板",
  ]);
});

test("今いるページは、同じパスと下の階層で判定する", () => {
  expect(isCurrentNavigation("/games", "/games")).toBe(true);
  expect(isCurrentNavigation("/games/four-shogi", "/games")).toBe(true);
  expect(isCurrentNavigation("/gamesx", "/games")).toBe(false);
  expect(isCurrentNavigation("/lobby", "/games")).toBe(false);
});

test("紹介ページ（/）だけヘッダーをロゴと「ログイン」にする", () => {
  expect(headerVariant("/")).toBe("intro");
  expect(headerVariant("/lobby")).toBe("site");
  expect(headerVariant(null)).toBe("site");
});
