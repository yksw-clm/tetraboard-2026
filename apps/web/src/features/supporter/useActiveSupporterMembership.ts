import { useEffect, useMemo, useState } from "react";
import type { SupporterMembership } from "@tetraboard/protocol";
import { accountRequestGeneration, isCurrentAccountRequest } from "../account/accountRequestScope";
import { useAccount } from "../account/useAccount";
import { matchesSupporterSession, readSupporterMembership } from "./supporterApi";

const maximumTimerDelay = 2_147_483_647;

export function useActiveSupporterMembership(page?: string): SupporterMembership | null {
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

  useEffect(() => {
    const current = (signal?: AbortSignal) =>
      isCurrentAccountRequest(scope.generation, signal) &&
      isConfirmedSession?.(scope.user) === true;
    if (!scope.confirmed || !current()) return;
    if (!scope.sessionViewerRef) {
      recheckSupporterSession?.();
      return;
    }

    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function check() {
      if (!current()) return;
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      const membership = await readSupporterMembership(signal).catch(() => null);
      if (!current(signal)) return;

      // 再確認中も、確認済みの結果には元の期限を適用します。
      clearTimeout(timer);
      if (
        !membership ||
        !matchesSupporterSession(scope.user, scope.sessionViewerRef, membership.viewerRef)
      ) {
        setSnapshot(undefined);
        return;
      }
      acceptSupporterSession?.();
      const expires = membership.until === null ? Infinity : Date.parse(membership.until);
      if (membership.active !== true || !(expires > Date.now())) {
        setSnapshot(undefined);
        return;
      }

      setSnapshot({ scope, membership, expires });
      if (expires !== Infinity) scheduleExpiry();
      function scheduleExpiry() {
        const remaining = expires - Date.now();
        if (remaining <= 0) {
          setSnapshot(undefined);
          void check();
        } else timer = setTimeout(scheduleExpiry, Math.min(remaining, maximumTimerDelay));
      }
    }

    function onVisibility() {
      if (document.visibilityState === "visible") void check();
    }
    document.addEventListener("visibilitychange", onVisibility);
    void check();
    return () => {
      controller?.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [scope, isConfirmedSession, recheckSupporterSession, acceptSupporterSession]);

  return confirmed &&
    sessionViewerRef &&
    snapshot?.scope === scope &&
    // eslint-disable-next-line react/purity -- タイマーの実行が遅れた場合も期限切れの表示を防ぎます。
    snapshot.expires > Date.now() &&
    isCurrentAccountRequest(generation)
    ? snapshot.membership
    : null;
}
