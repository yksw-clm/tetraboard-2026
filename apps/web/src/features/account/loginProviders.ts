import type { SocialProvider } from "./useSocialSignIn";

export const loginProvidersPath = "/api/account/login-providers";
export const loginProviderProfileHeader = "X-Account-Profile-Id";
export const loginProviders = ["google", "discord"] as const;
export const loginProviderNames = { google: "Google", discord: "Discord" };

export const linkResultMessages = {
  linked: "ログイン方法を追加しました。",
  already_linked: "このログイン方法はすでに連携済みです。",
  in_use:
    "このログイン方法は別の TetraBoard アカウントで使われています。現在のアカウントには、これまでの方法でログインできます。",
  cancelled: "連携をキャンセルしました。",
  restart: "手続きを最初からやり直してください。",
  unavailable: "連携の結果を確認できませんでした。ログイン方法を再読み込みしてください。",
};
export type LinkResult = keyof typeof linkResultMessages;

export function linkResult(value: unknown): LinkResult | null {
  return typeof value === "string" && Object.hasOwn(linkResultMessages, value)
    ? (value as LinkResult)
    : null;
}

export function loginProviderReturn(search: string) {
  const params = new URLSearchParams(search);
  const result = linkResult(params.get("linkResult"));
  if (!result || params.getAll("linkResult").length !== 1) return null;
  const attemptId = params.get("linkAttempt");
  if (params.size !== (attemptId === null ? 1 : 2)) return null;
  return { result, attemptId: isLinkAttemptId(attemptId) ? attemptId : null };
}

export function isLinkAttemptId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function readLoginProviders(
  body: unknown,
  profileId: string | null,
): SocialProvider[] | null {
  if (!profileId || !matchesLoginProviderProfile(body, profileId) || !("providers" in body))
    return null;
  const providers: unknown = body.providers;
  if (!Array.isArray(providers) || !providers.length) return null;
  const ordered = loginProviders.filter((provider) => providers.includes(provider));
  return ordered.length === providers.length &&
    ordered.every((provider, index) => provider === providers[index])
    ? ordered
    : null;
}

function matchesLoginProviderProfile(
  body: unknown,
  profileId: string | null,
): body is { profileId: string | null } {
  return Boolean(
    body && typeof body === "object" && "profileId" in body && body.profileId === profileId,
  );
}

export function loginProviderBlocker(
  body: unknown,
  profileCompleted: boolean,
  profileId: string | null,
) {
  if (!matchesLoginProviderProfile(body, profileId) || !("code" in body)) return null;
  if (body.code === "guest_merge_pending")
    return profileCompleted ? "/account?guestMerge=1" : "/account/setup?guestMerge=1";
  return body.code === "profile_setup_required" ? "/account/setup" : null;
}

export function loginProviderAuthorizationUrl(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("https://")) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.hash) return null;
    const endpoint = url.origin + url.pathname;
    return endpoint === "https://accounts.google.com/o/oauth2/v2/auth" ||
      endpoint === "https://discord.com/api/oauth2/authorize"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

const attemptKey = "tetraboard:login-provider-link";
const lifetimeMs = 10 * 60_000;

export function rememberLinkAttempt(id: string, identity: string, provider: SocialProvider) {
  try {
    sessionStorage.removeItem(attemptKey);
    sessionStorage.setItem(
      attemptKey,
      JSON.stringify({ id, identity, provider, startedAt: Date.now() }),
    );
  } catch {
    // 復帰後の一覧は保存領域を使わずに確認できます。
  }
}

export function readLinkAttempt(): {
  id: string;
  identity: string;
  provider: SocialProvider;
} | null {
  try {
    const attempt = JSON.parse(sessionStorage.getItem(attemptKey) ?? "null");
    const now = Date.now();
    return isLinkAttemptId(attempt?.id) &&
      typeof attempt.identity === "string" &&
      (attempt.provider === "google" || attempt.provider === "discord") &&
      typeof attempt.startedAt === "number" &&
      attempt.startedAt <= now &&
      now - attempt.startedAt < lifetimeMs
      ? { id: attempt.id, identity: attempt.identity, provider: attempt.provider }
      : null;
  } catch {
    return null;
  }
}

export function consumeLinkAttempt(id: string, identity: string): SocialProvider | null {
  try {
    const attempt = readLinkAttempt();
    if (attempt?.id !== id || attempt.identity !== identity) return null;
    sessionStorage.removeItem(attemptKey);
    return attempt.provider;
  } catch {
    return null;
  }
}
