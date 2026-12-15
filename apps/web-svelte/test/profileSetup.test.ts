import { expect, test } from "bun:test";
import { practicePath } from "@tetraboard/protocol/games";
import { publicLegalPages } from "@tetraboard/protocol/legal-pages";
import { profileSetupPath } from "../src/lib/client/profileSetup.ts";
import { readLoginProviders } from "../src/lib/client/socialProviders.ts";
const user = { name: "太郎", avatarUrl: null, profileCompleted: false };
const session = { status: "signed-in", user } as const;
const url = (path: string) => new URL(path, "https://tetraboard.net");
test("プロフィール未設定のときだけ初回設定に移し、統合の保留を引き継ぐ", () => {
  for (const path of [
    "/account",
    "/login",
    "/games/shogi",
    "/tournaments",
    "/rooms/12345",
    "/feedback/",
    "/account/deletion/",
    "/users/a",
  ])
    expect(profileSetupPath(session, url(path), {})).toBe("/account/setup");
  expect(profileSetupPath(session, url("/login?guestMerge"), {})).toBe(
    "/account/setup?guestMerge=1",
  );
  expect(profileSetupPath({ status: "signed-out" }, url("/login"), {})).toBeUndefined();
  expect(
    profileSetupPath(
      { status: "signed-in", user: { ...user, profileCompleted: true } },
      url("/login"),
      {},
    ),
  ).toBeUndefined();
});
test("React の除外 URL とサポーター決済からの復帰を維持する", () => {
  for (const path of [
    "/",
    "/account/setup",
    "/account/settings/",
    "/account?supporter",
    "/account/deletion",
    "/supporter/",
    "/how-to-play",
    "/feedback",
    "/games/four-shogi/rules/",
    "/tournaments/22/",
    "/posts/",
    "/posts/6",
    "/games/shogi/posts",
    "/updates/9",
    "/updates",
    "/matches/id",
    "/players/a",
    "/users/%40name",
    "/login?destination=admin",
    practicePath("shogi"),
    ...publicLegalPages.map((p) => p.path),
  ])
    expect(profileSetupPath(session, url(path), {})).toBeUndefined();
  expect(
    profileSetupPath(session, url("/account/"), { supporterCheckoutReturn: true }),
  ).toBeUndefined();
});
test("ログイン方法の取得失敗や不正な応答では X を出さない", async () => {
  for (const response of [
    () => Promise.reject(new Error()),
    () => Response.json({}, { status: 503 }),
    () => Response.json({ providers: ["twitter"] }),
  ])
    expect(await readLoginProviders(Object.assign(async () => response(), fetch))).toEqual([
      "google",
      "discord",
    ]);
});
