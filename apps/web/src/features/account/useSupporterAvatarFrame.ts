import { useCallback, useEffect, useRef, useState } from "react";
import type { SupporterAvatarFrame } from "@tetraboard/protocol";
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
  pendingEnabled?: boolean;
  saveStatus?: "saved" | "failed";
};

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
  const identity = `${user?.profileId ?? "anonymous"}:${identityGeneration}`;
  const scope = `${identity}:${generation}:${sessionViewerRef}`;
  const ready =
    !!user && !user.isGuest && !loading && !error && isConfirmedSession?.(user) === true;
  const [snapshot, setSnapshot] = useState<FrameSnapshot>();
  const [retry, setRetry] = useState(0);
  const request = useRef<{ controller: AbortController; generation: number; saving: boolean }>(
    null,
  );
  const recheckedIdentity = useRef<string | null>(null);
  const isCurrent = useCallback(
    (generation: number, signal: AbortSignal) =>
      isCurrentAccountRequest(generation, signal) && isConfirmedSession?.(user) === true,
    [isConfirmedSession, user],
  );
  const hold = useCallback(
    (controller: AbortController) => {
      controller.abort();
      setSnapshot(undefined);
      if (recheckedIdentity.current !== identity) {
        recheckedIdentity.current = identity;
        recheckSupporterSession?.();
      }
    },
    [identity, recheckSupporterSession],
  );
  const verified = useCallback(
    (viewerRef: string | undefined, controller: AbortController) => {
      if (matchesSupporterSession(user, sessionViewerRef, viewerRef)) {
        recheckedIdentity.current = null;
        return true;
      }
      hold(controller);
      return false;
    },
    [hold, sessionViewerRef, user],
  );

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const { signal } = controller;
    const requestGeneration = generation ?? accountRequestGeneration();
    request.current = { controller, generation: requestGeneration, saving: false };
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      controller.abort();
      setSnapshot(undefined);
    };
    window.addEventListener("pageshow", restore);
    void (async () => {
      if (!isCurrent(requestGeneration, signal)) return;
      if (!sessionViewerRef) {
        await Promise.resolve();
        if (isCurrent(requestGeneration, signal)) verified(undefined, controller);
        return;
      }
      try {
        const value = await readSupporterAvatarFrame(signal);
        if (isCurrent(requestGeneration, signal) && verified(value.viewerRef, controller))
          setSnapshot({ scope, value });
      } catch {
        if (isCurrent(requestGeneration, signal)) setSnapshot({ scope, value: null });
      }
    })();
    return () => {
      controller.abort();
      request.current = null;
      window.removeEventListener("pageshow", restore);
    };
  }, [generation, isCurrent, ready, retry, scope, sessionViewerRef, verified]);

  const view = ready && snapshot?.scope === scope ? snapshot : undefined;
  return {
    frame: view?.value?.available && view.value.enabled ? ("gold" as const) : undefined,
    available: view?.value?.available === true,
    enabled: view?.pendingEnabled ?? view?.value?.enabled ?? false,
    saving: view?.pendingEnabled !== undefined,
    loadFailed: view?.value === null,
    saveStatus: view?.saveStatus,
    retry() {
      setSnapshot(undefined);
      setRetry((previous) => previous + 1);
    },
    async save(enabled: boolean) {
      const active = request.current;
      const value = view?.value;
      if (!value?.available || !value.viewerRef || !active || active.saving) return;
      const { controller, generation } = active;
      const { signal } = controller;
      if (!isCurrent(generation, signal)) return;
      active.saving = true;
      setSnapshot({ scope, value, pendingEnabled: enabled });
      try {
        const result = await saveSupporterAvatarFrame(
          { enabled, viewerRef: value.viewerRef },
          signal,
        );
        if (!isCurrent(generation, signal)) return;
        if (result === "session_changed") hold(controller);
        else if (verified(result.viewerRef, controller))
          setSnapshot({ scope, value: result, saveStatus: "saved" });
      } catch {
        if (isCurrent(generation, signal)) setSnapshot({ scope, value, saveStatus: "failed" });
      } finally {
        active.saving = false;
      }
    },
  };
}
