import { expect, test } from "bun:test";
import { siteNavigation, accountPath } from "../src/lib/navigation.ts";
const nav = (path: string, mobile = false) =>
  siteNavigation(path, "shogi", { status: "signed-out" }, mobile);
test("PC は3項目、下部ナビはアカウントを加え、現在地は末尾の / を除き完全一致", () => {
  expect(nav("/").map((n) => n.label)).toEqual(["ホーム", "掲示板", "将棋"]);
  expect(nav("/", true).map((n) => n.href)).toEqual(["/", "/posts", "/games/shogi", "/login"]);
  expect(nav("/posts/").find((n) => n.active)?.label).toBe("掲示板");
  expect(nav("/posts/1").some((n) => n.active)).toBe(false);
  expect(nav("/rooms/12345", true)).toEqual([]);
  expect(nav("/account/matches/abc")).toEqual([]);
});
test("本人確認中はアカウント、未設定は初回設定へ進む", () => {
  expect(accountPath({ status: "loading" })).toBe("/account");
  expect(
    accountPath({
      status: "signed-in",
      user: { name: "", avatarUrl: null, profileCompleted: false },
    }),
  ).toBe("/account/setup");
});
