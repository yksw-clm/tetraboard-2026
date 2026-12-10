import { legalVersion } from "@tetraboard/protocol/privacy";
import { AcceptedGameRequest } from "./acceptedGameRequest";
import { exports } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { origin } from "./accountFixtures";

const request = (path: string, init?: RequestInit) =>
  exports.default.fetch(
    new AcceptedGameRequest(`${origin}/api${path}`, { redirect: "manual", ...init }),
  );

async function start() {
  const response = await request("/auth/sign-in/social", {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "X-Legal-Consent": legalVersion,
    },
    body: JSON.stringify({ provider: "discord" }),
  });
  expect(response.status).toBe(200);
  const url = new URL(((await response.json()) as { url: string }).url);
  return {
    state: url.searchParams.get("state")!,
    cookie: response.headers
      .getSetCookie()
      .map((v) => v.split(";")[0])
      .join("; "),
  };
}

const analytics = `tetraboard-2026.analytics=${crypto.randomUUID()}`;
const guest = `tetraboard-2026.guest=${"a".repeat(64)}`;

test("OAuth callback の失敗はエラーコードと Cookie の有無だけをログに出す", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const lost = await start();
    const missing = await request(
      `/auth/callback/discord?code=test-code&state=${encodeURIComponent(lost.state)}`,
      { headers: { Cookie: analytics } },
    );
    expect(new URL(missing.headers.get("location")!, origin).searchParams.get("error")).toBe(
      "state_mismatch",
    );
    expect(warn).toHaveBeenCalledWith("OAuth callback failed", {
      provider: "discord",
      error: "state_mismatch",
      returnPath: "/login",
      cookies: { analytics: true, state: false, guest: false },
    });

    warn.mockClear();
    const denied = await start();
    await request(
      `/auth/callback/discord?error=access_denied&state=${encodeURIComponent(denied.state)}`,
      { headers: { Cookie: `${denied.cookie}; ${guest}` } },
    );
    expect(warn).toHaveBeenCalledWith("OAuth callback failed", {
      provider: "discord",
      error: "access_denied",
      returnPath: "/login",
      cookies: { analytics: false, state: true, guest: true },
    });
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain(denied.state);
    expect(logged).not.toContain("a".repeat(64));

    warn.mockClear();
    const odd = await start();
    await request(
      `/auth/callback/discord?error=${encodeURIComponent("<script>")}&state=${encodeURIComponent(odd.state)}`,
      { headers: { Cookie: odd.cookie } },
    );
    expect(warn).toHaveBeenCalledWith(
      "OAuth callback failed",
      expect.objectContaining({ error: "unknown" }),
    );
  } finally {
    warn.mockRestore();
  }
});

test("OAuth callback がエラーなしで戻るときはログに出さない", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === "https://discord.com/api/oauth2/token")
      return Response.json({
        access_token: "fake-discord-token",
        token_type: "Bearer",
        expires_in: 3600,
        scope: "identify email",
      });
    if (decodeURIComponent(url) === "https://discord.com/api/users/@me")
      return Response.json({
        id: `${Date.now()}${Math.floor(Math.random() * 100000)}`,
        email: `${crypto.randomUUID()}@example.test`,
        username: "非公開Discord名",
        global_name: null,
        avatar: null,
        discriminator: "0",
        verified: true,
      });
    throw new Error(`Unexpected request: ${url}`);
  });
  try {
    const flow = await start();
    const response = await request(
      `/auth/callback/discord?code=test-code&state=${encodeURIComponent(flow.state)}`,
      { headers: { Cookie: flow.cookie } },
    );
    expect(response.headers.get("location")).toContain("/account/setup");
    expect(warn).not.toHaveBeenCalledWith("OAuth callback failed", expect.anything());
  } finally {
    fetchMock.mockRestore();
    warn.mockRestore();
  }
});
