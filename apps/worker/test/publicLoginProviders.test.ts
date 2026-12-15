import { expect, test } from "vitest";
import { getLoginProvidersContract } from "@tetraboard/protocol";
import { assetFixture } from "./publicAssetFixtures";

test.each([
  ["", "", ["google", "discord"]],
  ["id", "", ["google", "discord"]],
  ["", "secret", ["google", "discord"]],
  ["id", "secret", ["google", "twitter", "discord"]],
] as const)("公開するログイン方法は X の設定に従う (%#)", async (id, secret, providers) => {
  const assets = assetFixture({ X_CLIENT_ID: id, X_CLIENT_SECRET: secret });
  const response = await assets.fetch("/api" + getLoginProvidersContract.path);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ providers });
});
