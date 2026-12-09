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

export function xLoginEnabled() {
  return (
    typeof document !== "undefined" &&
    document
      .querySelector<HTMLMetaElement>('meta[name="tetraboard-login-providers"]')
      ?.content.split(/\s+/)
      .includes("twitter")
  );
}

export function loginProviderChoices() {
  return xLoginEnabled() ? "Google、XまたはDiscord" : "GoogleまたはDiscord";
}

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
