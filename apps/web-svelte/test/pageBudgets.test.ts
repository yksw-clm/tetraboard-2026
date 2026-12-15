import { expect, test } from "bun:test";
import { pageKind } from "../build/pageBudgets.ts";
import { routeGroups } from "../src/lib/routeGroups.ts";

test("ページの種類は、本番へ出すまとまりの表から決める", () => {
  for (const [routeId, group] of Object.entries(routeGroups))
    expect(pageKind(routeId)).toBe(
      group === "always" || group === "development" ? "public" : group,
    );
});

test("表にないルートはビルドを失敗させる", () => {
  expect(() => pageKind("/no-such-route")).toThrow("src/lib/routeGroups.ts");
});
