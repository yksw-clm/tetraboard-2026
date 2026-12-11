import { expect, test } from "bun:test";
import {
  canonicalPath,
  isDevelopmentOnlyRoute,
  isProductionOrigin,
} from "../src/lib/server/site.ts";

test("本番の公開 URL だけを本番とみなす", () => {
  expect(isProductionOrigin("https://tetraboard.net")).toBe(true);
  expect(isProductionOrigin("https://dev.tetraboard.net")).toBe(false);
  expect(isProductionOrigin("http://localhost:5175")).toBe(false);
});

test("試しのページのルートを見分ける", () => {
  expect(isDevelopmentOnlyRoute("/_web/dev/shell")).toBe(true);
  expect(isDevelopmentOnlyRoute("/_web/healthz")).toBe(false);
  expect(isDevelopmentOnlyRoute(null)).toBe(false);
});

test("/…/index.html と末尾のスラッシュを除いた正規のパスを返す", () => {
  expect(canonicalPath("/index.html")).toBe("/");
  expect(canonicalPath("/")).toBe("/");
  expect(canonicalPath("/games/shogi/index.html")).toBe("/games/shogi");
  expect(canonicalPath("/games/shogi/")).toBe("/games/shogi");
});
