import type { LoginProvider } from "@tetraboard/context-account";
import { env } from "cloudflare:workers";
import { expect } from "vitest";
import { responseCookies } from "../src/adapters/account/authCookies";
import worker from "../src/worker";
import type { AdminEnv } from "../src/admin/auth";
import {
  authPost,
  authRequest,
  beginLink,
  callbackCookie,
  createOAuthProfile,
  expectLinkResult,
  issuedSession,
  mockProviderHTTP,
  readNextLink,
  registeredFixture,
  type OAuthFlow,
  type OAuthProfile,
} from "./loginProviderFixtures";

export async function authenticateDeletion(
  oauth: Awaited<ReturnType<typeof mockProviderHTTP>>,
  profile: OAuthProfile,
  cookie: string,
) {
  const response = await authPost("/api/account/deletion/reauth", {}, cookie);
  expect(response.status).toBe(200);
  const { url } = await response.json<{ url: string }>();
  const flow: OAuthFlow = {
    url: new URL(url),
    session: cookie,
    binding: response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; "),
  };
  expect(new URL(flow.url.searchParams.get("redirect_uri")!).pathname).toBe(
    `/api/auth/callback/${profile.provider}`,
  );
  const result = await oauth.callback(flow, profile);
  expect(issuedSession(result)).not.toBe("");
  return responseCookies(
    new Request(env.APP_ORIGIN, { headers: { Cookie: callbackCookie(flow) } }),
    result,
  ).get("Cookie")!;
}

export async function submitDeletion(cookie: string, db = env.APP_DB, bindings: AdminEnv = env) {
  const pending: Promise<unknown>[] = [];
  const response = await worker.fetch(
    new Request(`${env.APP_ORIGIN}/api/account/deletion/confirm`, {
      method: "POST",
      headers: { Cookie: cookie, Origin: env.APP_ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: true }),
    }),
    { ...bindings, APP_DB: db },
    {
      waitUntil: (promise: Promise<unknown>) => {
        pending.push(promise);
      },
    } as unknown as ExecutionContext,
  );
  return { response, cleanup: Promise.all(pending) };
}

export async function confirmDeletion(cookie: string) {
  const { response, cleanup } = await submitDeletion(cookie);
  expect(response.status).toBe(202);
  const { receipt } = await response.json<{ receipt: string }>();
  return { receipt, cleanup };
}

export async function deletionState(receipt: string) {
  const response = await authPost("/api/account/deletion/status", { receipt });
  expect(response.status).toBe(200);
  return response.json<{ status: "processing" | "complete" }>();
}

export function getQueuedRevocations(id: string) {
  return env.APP_DB.prepare(
    "SELECT provider FROM deletion_revocations WHERE account_id=? ORDER BY provider",
  )
    .bind(id)
    .all<{ provider: LoginProvider }>()
    .then((result) => result.results.map(({ provider }) => provider));
}

const deletionApi = "/api/account/deletion";
export const deletionConfirmation = async (cookie: string) => {
  const response = await authRequest(`${deletionApi}/confirmation`, {
    headers: { Cookie: cookie },
  });
  expect(response.status).toBe(200);
  return response.json();
};

export async function beginDeletionProviderReauth(
  cookie: string,
  provider: LoginProvider,
  bindings?: AdminEnv,
) {
  const response = await authPost(`${deletionApi}/reauth-provider`, {}, cookie, bindings);
  expect(response.status).toBe(200);
  const { url } = await response.json<{ url: string }>();
  const authorization = new URL(url);
  expect(authorization.searchParams.get("redirect_uri")).toBe(
    `${env.APP_ORIGIN}/api/account/login-providers/callback/${provider}`,
  );
  return { url: authorization, session: cookie, binding: "" };
}

export function expectDeletionProviderReturn(response: Response, result = "") {
  expect(response.status).toBe(303);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("Location")).toBe(
    `/account/deletion${result ? `?providerReauth=${result}` : ""}`,
  );
  expect(issuedSession(response)).toBe("");
}

export async function dualDeletionSetup(source: LoginProvider) {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture(source);
  const added = createOAuthProfile(source === "google" ? "discord" : "google");
  const begin = await beginLink(added.provider, user.cookie);
  const next = readNextLink(await oauth.callback(begin, user.profile), begin);
  expectLinkResult(await oauth.callback(next, added), "linked");
  const cookie = await authenticateDeletion(oauth, user.profile, user.cookie);
  return { oauth, user, added, cookie };
}
