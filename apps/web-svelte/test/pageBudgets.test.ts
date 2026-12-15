import { expect, test } from "bun:test";
import { pageKind } from "../build/pageBudgets.ts";
import { routeGroups } from "../src/lib/routeGroups.ts";

test("棋譜は盤面の予算、ほかのページは本番へ出すまとまりの予算を使う", () => {
  for (const [routeId, group] of Object.entries(routeGroups))
    expect(pageKind(routeId)).toBe(
      routeId === "/matches/[matchId]" || routeId === "/account/matches/[matchId]"
        ? "board"
        : group === "always" || group === "development"
          ? "public"
          : group,
    );
});

test("表にないルートはビルドを失敗させる", () => {
  expect(() => pageKind("/no-such-route")).toThrow("src/lib/routeGroups.ts");
});
