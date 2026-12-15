import type { RegistrationCredential } from "@tetraboard/protocol";
import {
  clearRegistrationReturn,
  saveRegistrationReturn,
  type RegistrationReturn,
} from "./registrationReturn.ts";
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
  entry:
    | "guest-account"
    | "profile-edit"
    | "account-link"
    | "rated-match"
    | "login-page"
    | "room-result",
  game: GameId | null,
  path: () => string | RegistrationReturn | null,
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
  async function start(provider: SocialProvider, registration?: RegistrationCredential) {
    if (pending) return false;
    const target = path();
    const admin = target === "admin";
    const destination = typeof target === "string" ? { path: target } : target;
    const board = typeof target === "object" && target?.boardDraft;
    function save(started: boolean) {
      if (admin || !destination) clearRegistrationReturn();
      else return saveRegistrationReturn(destination, started);
    }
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
      if (!(await valid())) return false;
      if (!saveDraft && !board) save(true);
      const analytics = admin ? undefined : trackEntry();
      const response = await fetch("/api/auth/sign-in/social", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Legal-Consent": legalVersion },
        body: JSON.stringify({
          provider,
          analytics,
          destination: admin ? "admin" : undefined,
          registration: registration && {
            registrationId: registration.registrationId,
            secret: registration.secret,
          },
        }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      const result = (await response.json()) as { url?: string; message?: string } | null;
      if (!(await valid())) return false;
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
      if (board && !save(true)) {
        clearRegistrationReturn();
        throw new Error("下書きを保存できませんでした。もう一度お試しください。");
      }
      saveDraft?.();
      rememberXSignIn(provider === "twitter");
      window.location.assign(url.href);
      redirecting = true;
      return true;
    } catch (e) {
      if (controller.signal.aborted) return false;
      if (!saveDraft && !board) save(false);
      message = e instanceof Error ? e.message : "通信に失敗しました。もう一度お試しください。";
      return false;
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
