import { readable } from "svelte/store";
import type { getLoginProvidersContract } from "@tetraboard/protocol";
export const loginProviderNames = { google: "Google", twitter: "X", discord: "Discord" };
export type SocialProvider = keyof typeof loginProviderNames;

export const standardProviders = ["google", "discord"] as const;
export const providersWithX = ["google", "twitter", "discord"] as const;
export const xAuthorizationEndpoint = "https://x.com/i/oauth2/authorize";

export function isXAuthorizationUrl(url: URL) {
  return (
    !url.username &&
    !url.password &&
    !url.hash &&
    url.origin + url.pathname === xAuthorizationEndpoint
  );
}

export async function readLoginProviders(fetcher = fetch): Promise<readonly SocialProvider[]> {
  try {
    const path: typeof getLoginProvidersContract.path = "/login-providers";
    const response = await fetcher("/api" + path, {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (response.ok) {
      const body = (await response.json()) as { providers?: unknown };
      if (
        Array.isArray(body.providers) &&
        body.providers.length === providersWithX.length &&
        body.providers.every((value, i) => value === providersWithX[i])
      )
        return providersWithX;
    }
  } catch {
    // 取得できない場合は React の meta がないときと同じ選択肢を出す。
  }
  return standardProviders;
}

export const loginProviders = readable<readonly SocialProvider[]>(standardProviders, (set) => {
  let active = true;
  set(standardProviders);
  void readLoginProviders().then((providers) => {
    if (active) set(providers);
  });
  return () => {
    active = false;
  };
});

const xSignInKey = "tetraboard:x-sign-in";

export function rememberXSignIn(starting: boolean) {
  try {
    if (starting) sessionStorage.setItem(xSignInKey, String(Date.now()));
    else sessionStorage.removeItem(xSignInKey);
  } catch {
    // タブの情報がなければ一般のログインエラーを表示します。
  }
}

export function hasRecentXSignIn() {
  try {
    const elapsed = Date.now() - Number(sessionStorage.getItem(xSignInKey) ?? -Infinity);
    return elapsed >= 0 && elapsed < 10 * 60_000;
  } catch {
    return false;
  }
}
