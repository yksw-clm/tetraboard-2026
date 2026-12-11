import { expect, test } from "bun:test";
import { parseSession } from "../src/lib/client/session.ts";

test("ログイン状態の応答から殻に要る項目を取り出す", () => {
  expect(parseSession({ user: null })).toEqual({ status: "signed-out" });
  expect(
    parseSession({
      user: { name: "たろう", username: "taro", avatarUrl: null, profileCompleted: true },
    }),
  ).toEqual({
    status: "signed-in",
    user: { name: "たろう", profileCompleted: true, isGuest: undefined },
  });
  expect(
    parseSession({ user: { name: "ゲスト", profileCompleted: false, isGuest: true } }),
  ).toEqual({
    status: "signed-in",
    user: { name: "ゲスト", profileCompleted: false, isGuest: true },
  });
});

test("形の違う応答はエラーにする", () => {
  expect(parseSession(null)).toEqual({ status: "error" });
  expect(parseSession({})).toEqual({ status: "error" });
  expect(parseSession({ user: { name: 1, profileCompleted: true } })).toEqual({ status: "error" });
});
