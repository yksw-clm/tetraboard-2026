import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AccountProfile } from "@tetraboard/protocol";
import { accountRequestGeneration, isCurrentAccountRequest } from "./accountRequestScope";
import {
  consumeLinkAttempt,
  isLinkAttemptId,
  loginProviderAuthorizationUrl,
  loginProviderBlocker,
  loginProviderProfileHeader,
  loginProvidersPath,
  readLoginProviders,
  rememberLinkAttempt,
  type LinkResult,
} from "./loginProviders";
import { useAccount } from "./useAccount";
import { useAccountDataRequest } from "./useAccountDataRequest";
import type { SocialProvider } from "./useSocialSignIn";

type ProviderList =
  | { status: "ready"; providers: SocialProvider[] }
  | { status: "blocked"; destination: string }
  | { status: "failed" };
type LinkNotice = { result: LinkResult; provider: SocialProvider };
const startError = "連携を開始できませんでした。もう一度お試しください。";

function requestSignal(controller: AbortController) {
  return AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
}

export function useLoginProviders(
  user: AccountProfile,
  returnedResult: LinkResult | null,
  attemptId: unknown,
  leaving: boolean,
) {
  const { loading, error, refresh, recoverUnauthorized, isConfirmedSession, waitForSession } =
    useAccount();
  const { request, generation = accountRequestGeneration() } = useAccountDataRequest();
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<{
    generation: number;
    revision: number;
    list: ProviderList;
  } | null>(null);
  const [notice, setNotice] = useState<LinkNotice | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState<SocialProvider | null>(null);
  const read = useRef<AbortController | null>(null);
  const post = useRef<AbortController | null>(null);
  const list =
    loaded?.generation === generation && loaded.revision === revision ? loaded.list : null;
  const profileCompleted = user.profileCompleted;
  const profileId = user.profileId ?? null;

  useLayoutEffect(() => {
    const stop = () => {
      read.current?.abort();
      read.current = null;
      post.current?.abort();
      post.current = null;
    };
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setPending(null);
      setNotice(null);
      setMessage(null);
      void refresh("settings-restore");
    };
    const abortBackgroundStart = () => {
      if (document.visibilityState === "hidden") post.current?.abort();
    };
    window.addEventListener("pagehide", stop);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", abortBackgroundStart);
    return () => {
      stop();
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", abortBackgroundStart);
    };
  }, [refresh]);
  useLayoutEffect(() => {
    if (leaving) post.current?.abort();
  }, [leaving]);

  useEffect(() => {
    if (
      loading ||
      error ||
      leaving ||
      read.current ||
      (loaded?.generation === generation && loaded.revision === revision)
    )
      return;
    const controller = new AbortController();
    read.current = controller;
    void (async () => {
      let responseGeneration = generation;
      let next: ProviderList = { status: "failed" };
      try {
        const { response, generation: current } = await request(
          loginProvidersPath,
          requestSignal(controller),
          { [loginProviderProfileHeader]: profileId ?? "none" },
        );
        responseGeneration = current;
        if (response.ok) {
          const providers = readLoginProviders(await response.json(), profileId);
          if (providers) next = { status: "ready", providers };
        } else if (response.status === 409) {
          const destination = loginProviderBlocker(
            await response.json(),
            profileCompleted,
            profileId,
          );
          if (destination) next = { status: "blocked", destination };
        }
        if (!isCurrentAccountRequest(current)) next = { status: "failed" };
      } catch {
        // 認証世代が変わった場合は、現行の世代で取得し直します。
      } finally {
        if (read.current === controller) {
          read.current = null;
          setLoaded({ generation: responseGeneration, revision, list: next });
        }
      }
    })();
  }, [error, generation, leaving, loaded, loading, profileCompleted, profileId, request, revision]);

  useEffect(() => {
    if (
      !returnedResult ||
      !isLinkAttemptId(attemptId) ||
      !profileId ||
      list?.status !== "ready" ||
      loading ||
      error ||
      leaving
    )
      return;
    const provider = consumeLinkAttempt(attemptId, profileId);
    // 本人を確認した一覧と、タブに残る対応する操作を一緒に確定します。
    // eslint-disable-next-line react/set-state-in-effect
    if (provider) setNotice({ result: returnedResult, provider });
  }, [attemptId, error, leaving, list, loading, profileId, returnedResult]);

  async function start(provider: SocialProvider) {
    if (
      post.current ||
      loading ||
      error ||
      !profileId ||
      leaving ||
      list?.status !== "ready" ||
      list.providers.includes(provider) ||
      !isCurrentAccountRequest(generation) ||
      isConfirmedSession?.(user) === false
    )
      return;
    const controller = new AbortController();
    post.current = controller;
    setPending(provider);
    setNotice(null);
    setMessage(null);
    const current = () =>
      isCurrentAccountRequest(generation, controller.signal) &&
      isConfirmedSession?.(user) !== false &&
      document.visibilityState !== "hidden";
    let redirecting = false;
    try {
      const checking = waitForSession?.(generation);
      if (checking && !(await checking)) return;
      if (!current()) return;
      const response = await fetch(`${loginProvidersPath}/link`, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, profileId }),
        signal: requestSignal(controller),
      });
      if (!current()) return;
      if (response.status === 401) {
        const session = await recoverUnauthorized?.(generation);
        if (
          !controller.signal.aborted &&
          (!session ||
            (session.status === "authenticated" && isCurrentAccountRequest(session.generation)))
        )
          setMessage(startError);
        return;
      }
      if (response.status === 409) {
        const destination = loginProviderBlocker(
          await response.json(),
          profileCompleted,
          profileId,
        );
        if (!current()) return;
        if (!destination) throw new Error();
        setLoaded({ generation, revision, list: { status: "blocked", destination } });
        return;
      }
      if (!response.ok) throw new Error();
      const body: unknown = await response.json();
      const rechecking = waitForSession?.(generation);
      if (rechecking && !(await rechecking)) return;
      if (!current()) return;
      if (!body || typeof body !== "object" || !("status" in body)) throw new Error();
      if (body.status === "already_linked") {
        setNotice({ result: "already_linked", provider });
        setRevision((value) => value + 1);
        return;
      }
      const url =
        body.status === "redirect" && "url" in body && loginProviderAuthorizationUrl(body.url);
      if (!url || !("attemptId" in body) || !isLinkAttemptId(body.attemptId)) throw new Error();
      rememberLinkAttempt(body.attemptId, profileId, provider);
      try {
        window.location.assign(url);
        redirecting = true;
      } catch {
        consumeLinkAttempt(body.attemptId, profileId);
        throw new Error();
      }
    } catch {
      if (current()) setMessage(startError);
    } finally {
      if (!redirecting && post.current === controller) {
        post.current = null;
        setPending(null);
      }
    }
  }

  return { list, notice, message, pending, start, reload: () => setRevision((value) => value + 1) };
}
