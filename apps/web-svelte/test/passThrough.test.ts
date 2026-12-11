import { describe, expect, test } from "bun:test";
import { isCrossSiteSubmission, isPassThrough } from "../src/lib/server/passThrough.ts";

const origin = "https://tetraboard.net";
const request = (method: string, headers: Record<string, string> = {}) =>
  new Request(`${origin}/form`, { method, headers });

describe("isPassThrough", () => {
  test("自分のルートにないリクエストだけをサーバーの Worker へ渡す", () => {
    expect(isPassThrough(null)).toBe(true);
    expect(isPassThrough("/_web/healthz")).toBe(false);
  });
});

describe("isCrossSiteSubmission", () => {
  test("他サイトからのフォームの送信を拒否する", () => {
    for (const type of [
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
      "text/plain;charset=UTF-8",
    ])
      expect(
        isCrossSiteSubmission(
          request("POST", { origin: "https://evil.example", "content-type": type }),
          origin,
        ),
      ).toBe(true);
    expect(isCrossSiteSubmission(request("DELETE"), origin)).toBe(true);
  });

  test("同じオリジン、読み取り、事前確認が要る本文の送信は通す", () => {
    expect(
      isCrossSiteSubmission(
        request("POST", { origin, "content-type": "application/x-www-form-urlencoded" }),
        origin,
      ),
    ).toBe(false);
    expect(isCrossSiteSubmission(request("GET", { origin: "https://evil.example" }), origin)).toBe(
      false,
    );
    expect(
      isCrossSiteSubmission(
        request("POST", { origin: "https://evil.example", "content-type": "application/json" }),
        origin,
      ),
    ).toBe(false);
  });
});
