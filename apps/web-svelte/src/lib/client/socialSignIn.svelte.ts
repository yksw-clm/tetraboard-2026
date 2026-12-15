import { onMount } from "svelte";
import type { GameId } from "@tetraboard/protocol/games";
import { legalVersion } from "@tetraboard/protocol/legal-consent";
import { session, latestSessionCheck } from "./session.svelte.ts";
import { registrationContext, sendRegistrationEntry } from "#lib/client/registrationAnalytics.ts";
import {
  loginProviderNames,
  isXAuthorizationUrl,
  rememberXSignIn,
  type SocialProvider,
} from "#lib/client/socialProviders.ts";

export function socialSignIn(
  entry: "account-link" | "rated-match",
  game: GameId | null,
  path: () => string,
  saveDraft?: () => void,
) {
  let request: AbortController | undefined;

  let pending = $state<SocialProvider>();
  let message = $state<string>();
  let analytics: ReturnType<typeof registrationContext> | undefined;
  function trackEntry() {
    if (!analytics) {
      analytics = registrationContext(entry, game);
      sendRegistrationEntry(analytics);
    }
    return analytics;
  }

  onMount(() => {
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      request?.abort();
      pending = undefined;
    }
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pageshow", restore);
      request?.abort();
    };
  });
  function save(oauthStarted: boolean) {
    try {
      sessionStorage.setItem(
        "tetraboard:registration-return",
        JSON.stringify({ path: path(), createdAt: Date.now(), oauthStarted }),
      );
    } catch {
      /* 保存できなくてもログインを続けます。 */
    }
  }
  async function start(provider: SocialProvider) {
    if (pending) return;
    const controller = new AbortController();
    request = controller;
    pending = provider;
    message = undefined;
    const current = session.current;
    async function valid() {
      const check = latestSessionCheck();
      if (check?.pending && !(await check.promise)) return false;
      return !controller.signal.aborted && current === session.current;
    }
    let redirecting = false;
    try {
      if (!(await valid())) return;
      if (!saveDraft) save(true);
      const analytics = trackEntry();
      const response = await fetch("/api/auth/sign-in/social", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Legal-Consent": legalVersion },
        body: JSON.stringify({ provider, analytics }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      const result = (await response.json()) as { url?: string; message?: string } | null;
      if (!(await valid())) return;
      if (!response.ok)
        throw new Error(result?.message ?? "通信に失敗しました。もう一度お試しください。");
      const url = result?.url ? new URL(result.url) : null;
      if (
        !url ||
        !(provider === "twitter"
          ? isXAuthorizationUrl(url)
          : url.origin ===
            (provider === "google" ? "https://accounts.google.com" : "https://discord.com"))
      )
        throw new Error(loginProviderNames[provider] + "ログインを開始できませんでした。");
      saveDraft?.();
      rememberXSignIn(provider === "twitter");
      window.location.assign(url.href);
      redirecting = true;
    } catch (e) {
      if (controller.signal.aborted) return;
      if (!saveDraft) save(false);
      message = e instanceof Error ? e.message : "通信に失敗しました。もう一度お試しください。";
    } finally {
      if (!redirecting && !controller.signal.aborted) pending = undefined;
    }
  }

  return {
    trackEntry,
    start,
    get pending() {
      return pending;
    },
    get message() {
      return message;
    },
  };
}
