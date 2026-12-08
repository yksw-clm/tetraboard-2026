import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  avatarFrameMaxAgeMs,
  avatarFrameRefreshMs,
  avatarFrameTimeoutMs,
  type SupporterAvatarFrame,
} from "@tetraboard/protocol";
import {
  matchesSupporterSession,
  readSupporterAvatarFrame,
  saveSupporterAvatarFrame,
} from "../supporter/supporterApi";
import { accountRequestGeneration, isCurrentAccountRequest } from "./accountRequestScope";
import { useAccount } from "./useAccount";

type FrameSnapshot = {
  scope: string;
  value: SupporterAvatarFrame | null;
  expiresAt?: number;
  pendingEnabled?: boolean;
  saveStatus?: "saved" | "failed";
};
type Actions = {
  retry: () => void;
  save: (value: SupporterAvatarFrame, enabled: boolean) => Promise<void>;
};
const isVisible = () => document.visibilityState !== "hidden" && navigator.onLine !== false;
const announceSave = (pending: boolean) =>
  window.dispatchEvent(new CustomEvent("avatarframechange", { detail: pending }));

export function useSupporterAvatarFrame() {
  const {
    user,
    loading,
    error,
    generation,
    identityGeneration,
    isConfirmedSession,
    sessionViewerRef,
    recheckSupporterSession,
  } = useAccount();
  const requestGeneration = generation ?? accountRequestGeneration();
  const identity = `${user?.profileId ?? "anonymous"}:${identityGeneration}`;
  const scope = `${identity}:${requestGeneration}:${sessionViewerRef}`;
  const ready =
    !!user && !user.isGuest && !loading && !error && isConfirmedSession?.(user) === true;
  const [snapshot, setSnapshot] = useState<FrameSnapshot>();
  const actions = useRef<Actions>(null);
  const recheckedIdentity = useRef<string | null>(null);

  useEffect(() => {
    if (!ready || !sessionViewerRef) return;
    let controller: AbortController | undefined;
    let renewal: ReturnType<typeof setTimeout> | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let saving = false;
    let returning = false;
    const current = (signal?: AbortSignal) =>
      isCurrentAccountRequest(requestGeneration, signal) && isConfirmedSession?.(user) === true;

    function stop() {
      controller?.abort();
      controller = undefined;
      clearTimeout(timeout);
      clearTimeout(renewal);
      if (saving) announceSave(false);
      saving = false;
    }
    function verified(viewerRef: string | undefined) {
      if (matchesSupporterSession(user, sessionViewerRef, viewerRef)) {
        recheckedIdentity.current = null;
        return true;
      }
      stop();
      setSnapshot(undefined);
      if (recheckedIdentity.current !== identity) {
        recheckedIdentity.current = identity;
        recheckSupporterSession?.();
      }
      return false;
    }
    function begin(onTimeout: () => void) {
      const request = new AbortController();
      controller = request;
      timeout = setTimeout(() => {
        if (!current(request.signal)) return;
        stop();
        onTimeout();
        renewal = setTimeout(read, avatarFrameRefreshMs);
      }, avatarFrameTimeoutMs);
      return request;
    }
    function finish(request: AbortController, startedAt: number) {
      if (!current(request.signal) || controller !== request) return;
      controller = undefined;
      clearTimeout(timeout);
      if (saving) announceSave(false);
      saving = false;
      renewal = setTimeout(read, Math.max(startedAt + avatarFrameRefreshMs - Date.now(), 0));
    }
    function read() {
      stop();
      if (!isVisible() || !current()) return;
      returning = false;
      const startedAt = Date.now();
      const failed = () => {
        const now = Date.now();
        const keepConfirmed = returning;
        setSnapshot((previous) =>
          keepConfirmed && previous?.scope === scope && (previous.expiresAt ?? 0) > now
            ? previous
            : { scope, value: null },
        );
      };
      const request = begin(failed);
      void (async () => {
        try {
          const value = await readSupporterAvatarFrame(request.signal);
          if (!current(request.signal)) return;
          if (!value) setSnapshot({ scope, value: null });
          else if (verified(value.viewerRef))
            setSnapshot({ scope, value, expiresAt: startedAt + avatarFrameMaxAgeMs });
        } catch {
          if (current(request.signal)) failed();
        } finally {
          finish(request, startedAt);
        }
      })();
    }
    function retry() {
      setSnapshot(undefined);
      read();
    }
    function onReturn() {
      // 隠れたときは通信だけを止めます。保存中だった場合は保存の表示を残さないよう取り直します。
      if (!isVisible()) return saving ? retry() : stop();
      if (saving) return;
      const now = Date.now();
      setSnapshot((previous) =>
        previous?.expiresAt && previous.expiresAt <= now
          ? { ...previous, expiresAt: undefined }
          : previous,
      );
      if (!controller) read();
      returning = true;
    }
    function pause() {
      stop();
      setSnapshot(undefined);
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) retry();
    }
    actions.current = {
      retry,
      async save(value, enabled) {
        if (!value.viewerRef || !isVisible() || !current() || saving) return;
        stop();
        const startedAt = Date.now();
        const failed = () => setSnapshot({ scope, value, saveStatus: "failed" });
        const request = begin(failed);
        saving = true;
        setSnapshot({ scope, value, pendingEnabled: enabled });
        announceSave(true);
        try {
          const result = await saveSupporterAvatarFrame(
            { enabled, viewerRef: value.viewerRef },
            request.signal,
          );
          if (!current(request.signal)) return;
          if (result === "session_changed") verified(undefined);
          else if (verified(result.viewerRef))
            setSnapshot({
              scope,
              value: result,
              saveStatus: "saved",
              expiresAt: startedAt + avatarFrameMaxAgeMs,
            });
        } catch {
          if (current(request.signal)) failed();
        } finally {
          finish(request, startedAt);
        }
      },
    };
    window.addEventListener("pagehide", pause);
    window.addEventListener("pageshow", restore);
    window.addEventListener("online", retry);
    window.addEventListener("offline", retry);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    read();
    return () => {
      stop();
      actions.current = null;
      window.removeEventListener("pagehide", pause);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("online", retry);
      window.removeEventListener("offline", retry);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [
    identity,
    isConfirmedSession,
    ready,
    recheckSupporterSession,
    requestGeneration,
    scope,
    sessionViewerRef,
    user,
  ]);

  const view = ready && snapshot?.scope === scope ? snapshot : undefined;
  useEffect(() => {
    if (!view?.expiresAt) return;
    const timer = setTimeout(
      () =>
        setSnapshot((current) => (current === view ? { ...view, expiresAt: undefined } : current)),
      Math.max(0, view.expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [view]);
  const available = view?.value?.available === true;
  const fresh = (view?.expiresAt ?? 0) > Date.now();
  return {
    frame:
      view?.value?.available && view.value.enabled && fresh && view.pendingEnabled === undefined
        ? ("gold" as const)
        : undefined,
    isSupporter: available && fresh && isCurrentAccountRequest(requestGeneration),
    available,
    enabled: view?.pendingEnabled ?? view?.value?.enabled ?? false,
    saving: view?.pendingEnabled !== undefined,
    loadFailed: view?.value === null,
    saveStatus: view?.saveStatus,
    retry: () => actions.current?.retry(),
    async save(enabled: boolean) {
      if (view?.value?.available) await actions.current?.save(view.value, enabled);
    },
  };
}

export const SupporterFrameContext = createContext<ReturnType<
  typeof useSupporterAvatarFrame
> | null>(null);

export function useOwnAvatarFrame() {
  return useContext(SupporterFrameContext)?.frame;
}

export function useIsSupporter() {
  return useContext(SupporterFrameContext)?.isSupporter === true;
}
