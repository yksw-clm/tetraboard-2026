import type { LoginProvider } from "@tetraboard/context-account";

export const providerHTTPTimeoutMs = 10_000;

const userInfoEndpoints: Record<LoginProvider, string> = {
  google: "https://openidconnect.googleapis.com/v1/userinfo",
  discord: "https://discord.com/api/users/@me",
  twitter: "https://api.x.com/2/users/me",
};

export async function providerAccessSubject(provider: LoginProvider, token: string) {
  const response = await fetch(userInfoEndpoints[provider], {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "manual",
    signal: AbortSignal.timeout(providerHTTPTimeoutMs),
  });
  if (response.status === 401 || response.status === 403) return null;
  if (response.status === 400) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
    if (body?.error === "invalid_token") return null;
  }
  if (!response.ok) throw new Error("Provider credential could not be checked");
  const profile = (await response.json()) as {
    sub?: unknown;
    id?: unknown;
    data?: { id?: unknown };
  } | null;
  if (provider === "twitter") {
    const id = profile?.data?.id;
    if (typeof id === "string" && /^[0-9]+$/.test(id)) return id;
    throw new Error("Provider credential subject missing");
  }
  const subject = provider === "google" ? profile?.sub : profile?.id;
  if (typeof subject !== "string" || !subject)
    throw new Error("Provider credential subject missing");
  return subject;
}
