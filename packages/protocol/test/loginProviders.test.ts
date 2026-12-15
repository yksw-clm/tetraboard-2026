import { expect, test } from "bun:test";
import { getLoginProvidersContract as contract } from "../src/index";

test("公開ログイン方法は表示順の一覧だけを返す", () => {
  expect(contract).toMatchObject({ method: "GET", path: "/login-providers" });
  for (const providers of [
    ["google", "discord"],
    ["google", "twitter", "discord"],
  ]) {
    expect({ providers }).toEqual(contract.response.parse({ providers }));
    expect(contract.response.safeParse({ providers, secret: "unexpected" }).success).toBe(false);
  }
  expect(contract.response.safeParse({ providers: ["twitter"] }).success).toBe(false);
});
