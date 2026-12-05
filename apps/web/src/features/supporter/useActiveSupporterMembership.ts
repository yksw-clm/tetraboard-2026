import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { SupporterMembership } from "@tetraboard/protocol";
import { accountRequestGeneration, isCurrentAccountRequest } from "../account/accountRequestScope";
import { useAccount } from "../account/useAccount";
import { matchesSupporterSession, readSupporterMembership } from "./supporterApi";

const maximumTimerDelay = 2_147_483_647;
const recheckIntervalMs = 60_000;
const requestTimeoutMs = 10_000;

export function useActiveSupporterMembership({
  page,
  recheckWhileVisible = false,
}: { page?: string; recheckWhileVisible?: boolean } = {}): SupporterMembership | null {
  const {
    user,
    loading,
    error,
    generation = accountRequestGeneration(),
    identityGeneration,
    sessionViewerRef,
    isConfirmedSession,
    recheckSupporterSession,
    acceptSupporterSession,
  } = useAccount();
  const confirmed = Boolean(
    user && !user.isGuest && !loading && !error && isConfirmedSession?.(user) === true,
  );
  const scope = useMemo(
    () => ({ user, generation, identityGeneration, sessionViewerRef, confirmed, page }),
    [user, generation, identityGeneration, sessionViewerRef, confirmed, page],
  );
  const [snapshot, setSnapshot] = useState<{
    scope: typeof scope;
    membership: SupporterMembership;
    expires: number;
  }>();
  const canRecheck = useEffectEvent(
    () => recheckWhileVisible && document.visibilityState === "visible",
  );
  const updateSchedule = useRef<() => void>(undefined);

  useEffect(() => {
    const current = (signal?: AbortSignal) =>
      isCurrentAccountRequest(scope.generation, signal) &&
      isConfirmedSession?.(scope.user) === true;
    if (!scope.confirmed || !current()) return;
    if (!scope.sessionViewerRef) {
      recheckSupporterSession?.();
      return;
    }

    let request:
      | { controller: AbortController; periodic: boolean; timeout: ReturnType<typeof setTimeout> }
      | undefined;
    let checkTimer: ReturnType<typeof setTimeout> | undefined;
    let expires = Infinity;
    let recheckAt = Infinity;

    function cancelRequest() {
      if (!request) return;
      const { controller, timeout } = request;
      request = undefined;
      clearTimeout(timeout);
      controller.abort();
    }

    function clearMembership() {
      expires = Infinity;
      recheckAt = Infinity;
      setSnapshot(undefined);
    }

    function schedule() {
      clearTimeout(checkTimer);
      if (!current()) return;
      const recheckDelay = !request && canRecheck() ? recheckAt - performance.now() : Infinity;
      const delay = Math.min(expires - Date.now(), recheckDelay);
      if (Number.isFinite(delay)) {
        checkTimer = setTimeout(onCheckDue, Math.min(Math.max(0, delay), maximumTimerDelay));
      }
    }

    function onCheckDue() {
      if (expires <= Date.now()) void check();
      else if (!request && canRecheck() && recheckAt <= performance.now())
        void check({ periodic: true });
      else schedule();
    }

    async function check({ periodic = false } = {}) {
      if (!current()) return;
      // 期限前に始めた照会が残っていても、期限に達した時点で表示を戻します。
      if (expires <= Date.now()) {
        clearMembership();
        cancelRequest();
      }
      if (request) return;

      const controller = new AbortController();
      const { signal } = controller;
      const startedAt = performance.now();
      const timeout = setTimeout(() => {
        cancelRequest();
        if (!current()) return;
        if (!periodic || canRecheck()) clearMembership();
        schedule();
      }, requestTimeoutMs);
      request = { controller, periodic, timeout };
      schedule();

      const membership = await readSupporterMembership(signal).catch(() => null);
      if (!current(signal)) return;
      clearTimeout(timeout);
      request = undefined;
      if (periodic && !canRecheck()) {
        schedule();
        return;
      }

      if (
        performance.now() - startedAt < requestTimeoutMs &&
        membership &&
        matchesSupporterSession(scope.user, scope.sessionViewerRef, membership.viewerRef)
      ) {
        acceptSupporterSession?.();
        const until = membership.until === null ? Infinity : Date.parse(membership.until);
        if (membership.active === true && until > Date.now()) {
          expires = until;
          recheckAt = startedAt + recheckIntervalMs;
          setSnapshot({ scope, membership, expires });
          schedule();
          return;
        }
      }
      clearMembership();
      schedule();
    }

    function onRecheckVisibilityChange() {
      if (!canRecheck() && request?.periodic) cancelRequest();
      schedule();
    }

    function onVisibility() {
      if (document.visibilityState === "visible") void check();
      else onRecheckVisibilityChange();
    }
    updateSchedule.current = onRecheckVisibilityChange;
    document.addEventListener("visibilitychange", onVisibility);
    void check();
    return () => {
      updateSchedule.current = undefined;
      cancelRequest();
      clearTimeout(checkTimer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [scope, isConfirmedSession, recheckSupporterSession, acceptSupporterSession]);

  useEffect(() => {
    updateSchedule.current?.();
  }, [recheckWhileVisible]);

  return confirmed &&
    sessionViewerRef &&
    snapshot?.scope === scope &&
    // eslint-disable-next-line react/purity -- タイマーの実行が遅れた場合も期限切れの表示を防ぎます。
    snapshot.expires > Date.now() &&
    isCurrentAccountRequest(generation)
    ? snapshot.membership
    : null;
}
