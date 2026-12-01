import type { LoginProvider } from "@tetraboard/context-account";

export const providerHTTPTimeoutMs = 10_000;

export async function providerAccessSubject(provider: LoginProvider, token: string) {
  const endpoint =
    provider === "google"
      ? "https://openidconnect.googleapis.com/v1/userinfo"
      : "https://discord.com/api/users/@me";
  const response = await fetch(endpoint, {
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
  const profile = (await response.json()) as { sub?: unknown; id?: unknown } | null;
  const subject = provider === "google" ? profile?.sub : profile?.id;
  if (typeof subject !== "string" || !subject)
    throw new Error("Provider credential subject missing");
  return subject;
}
