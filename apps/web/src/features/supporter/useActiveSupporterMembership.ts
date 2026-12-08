import { useCallback, useEffect, useEffectEvent, useMemo, useSyncExternalStore } from "react";
import type { SupporterMembership } from "@tetraboard/protocol";
import { accountRequestGeneration, isCurrentAccountRequest } from "../account/accountRequestScope";
import { useAccount, type SupporterSession } from "../account/useAccount";
import {
  finishSupporterFocusRecheck,
  membershipRequestTimeoutMs,
  supporterMembershipInvalidators,
} from "./supporterMembershipRecheck";
import { readSupporterMembership } from "./supporterApi";

const maximumTimerDelay = 2_147_483_647;
const recheckIntervalMs = 60_000;

type ConfirmedMembership = { membership: SupporterMembership; expires: number };
type Snapshot = ConfirmedMembership | null | undefined;
type Observer = {
  boardDeadline: () => number | undefined;
  current: () => boolean;
  canRecheck: () => boolean;
  acceptSession: () => void;
};

function createMembershipCheck(session: SupporterSession) {
  const observers = new Set<Observer>();
  const listeners = new Set<() => void>();
  let snapshot: Snapshot;
  let request: { controller: AbortController; periodic: boolean; deadline: number } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let recheckAt = Infinity;

  function publish(next: Snapshot) {
    if (next !== undefined) finishSupporterFocusRecheck(session);
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function cancelRequest() {
    if (!request) return;
    const { controller } = request;
    request = undefined;
    controller.abort();
  }

  function canRecheck() {
    return (
      document.visibilityState === "visible" &&
      [...observers].some((observer) => observer.current() && observer.canRecheck())
    );
  }

  // ヘッダーが先に照会を始めた場合も、待機中の盤と期限を共有します。
  function requestDeadline(deadline: number) {
    for (const observer of observers) {
      if (observer.current()) deadline = Math.min(deadline, observer.boardDeadline() ?? Infinity);
    }
    return deadline;
  }

  function requestTimeLeft() {
    return request ? requestDeadline(request.deadline) - performance.now() : Infinity;
  }

  function membershipTimeLeft() {
    return snapshot ? snapshot.expires - Date.now() : Infinity;
  }

  function expireMembershipIfDue() {
    const expiryDelay = membershipTimeLeft();
    // タイマーが遅れても、先に到達した期限を処理します。
    if (expiryDelay > 0 || expiryDelay >= requestTimeLeft()) return false;
    cancelRequest();
    recheckAt = Infinity;
    publish(null);
    return true;
  }

  function schedule() {
    clearTimeout(timer);
    if (observers.size === 0) return;
    const recheckDelay = !request && canRecheck() ? recheckAt - performance.now() : Infinity;
    const delay = Math.min(requestTimeLeft(), membershipTimeLeft(), recheckDelay);
    if (Number.isFinite(delay)) {
      timer = setTimeout(
        () => {
          if (expireMembershipIfDue()) void check();
          else if (request && requestTimeLeft() <= 0) {
            const { periodic } = request;
            cancelRequest();
            if (
              (!periodic || canRecheck()) &&
              [...observers].some((observer) => observer.current())
            ) {
              recheckAt = Infinity;
              publish(null);
            }
            schedule();
          } else if (!request && canRecheck() && recheckAt <= performance.now()) void check(true);
          else schedule();
        },
        Math.min(Math.max(0, delay), maximumTimerDelay),
      );
    }
  }

  async function check(periodic = false) {
    expireMembershipIfDue();
    const observer = [...observers].find((candidate) => candidate.current());
    if (request || !observer) {
      schedule();
      return;
    }

    const startedAt = performance.now();
    const deadline = startedAt + membershipRequestTimeoutMs;
    if (startedAt >= requestDeadline(deadline)) {
      recheckAt = Infinity;
      publish(null);
      schedule();
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    request = { controller, periodic, deadline };
    schedule();

    const membership = await readSupporterMembership(signal).catch(() => null);
    if (signal.aborted) return;
    if (!observer.current() || (periodic && !canRecheck())) {
      request = undefined;
      schedule();
      return;
    }
    if (expireMembershipIfDue()) {
      void check();
      return;
    }
    request = undefined;

    if (
      performance.now() < requestDeadline(deadline) &&
      membership?.viewerRef === session.viewerRef
    ) {
      observer.acceptSession();
      const expires = membership.until === null ? Infinity : Date.parse(membership.until);
      if (membership.active === true && expires > Date.now()) {
        recheckAt = startedAt + recheckIntervalMs;
        publish({ membership, expires });
        schedule();
        return;
      }
    }
    recheckAt = Infinity;
    publish(null);
    schedule();
  }

  function reschedule() {
    if (!canRecheck() && request?.periodic) cancelRequest();
    schedule();
  }

  function onVisibility() {
    if (document.visibilityState === "visible") void check();
    else reschedule();
  }

  return {
    getSnapshot: () => snapshot,
    invalidate() {
      cancelRequest();
      recheckAt = Infinity;
      publish(undefined);
      schedule();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    connect(observer: Observer) {
      if (observers.size === 0) document.addEventListener("visibilitychange", onVisibility);
      observers.add(observer);
      void check();
      return () => {
        observers.delete(observer);
        if (observers.size > 0) {
          reschedule();
          return;
        }
        cancelRequest();
        clearTimeout(timer);
        document.removeEventListener("visibilitychange", onVisibility);
        // 画面間で持ち越せるのは同じ確認済みセッションの有効な資格だけです。
        if (!snapshot || snapshot.expires <= Date.now()) publish(undefined);
      };
    },
    reschedule,
  };
}

const checks = new WeakMap<SupporterSession, ReturnType<typeof createMembershipCheck>>();
const noSubscription = () => () => {};
const noSnapshot = () => undefined;

function membershipCheck(session: SupporterSession) {
  const existing = checks.get(session);
  if (existing) return existing;
  const check = createMembershipCheck(session);
  checks.set(session, check);
  supporterMembershipInvalidators.set(session, check.invalidate);
  return check;
}

export function useSupporterMembershipCheck({
  page,
  recheckWhileVisible = false,
  boardMembershipDeadline,
}: { page?: string; recheckWhileVisible?: boolean; boardMembershipDeadline?: number } = {}) {
  const {
    user,
    loading,
    revalidating,
    focusCheckFailed,
    error,
    generation = accountRequestGeneration(),
    sessionViewerRef,
    supporterSession,
    isCurrentSupporterSession,
    isConfirmedSession,
    recheckSupporterSession,
    acceptSupporterSession,
  } = useAccount();
  const confirmed =
    user &&
    !user.isGuest &&
    !loading &&
    !revalidating &&
    !focusCheckFailed &&
    !error &&
    isConfirmedSession?.(user) === true;
  const session = useMemo(() => {
    if (!confirmed || !user.profileId || !sessionViewerRef || !isCurrentAccountRequest(generation))
      return undefined;
    return supporterSession ?? { profileId: user.profileId, viewerRef: sessionViewerRef };
  }, [confirmed, user, generation, sessionViewerRef, supporterSession]);
  // eslint-disable-next-line react/use-memo -- セッションごとの外部ストアはタブ内で共有します。
  const check = useMemo(() => session && membershipCheck(session), [session]);
  const snapshot = useSyncExternalStore(
    check?.subscribe ?? noSubscription,
    check?.getSnapshot ?? noSnapshot,
    noSnapshot,
  );
  const canRecheck = useEffectEvent(() => recheckWhileVisible);
  const acceptSession = useEffectEvent(() => acceptSupporterSession?.());
  const boardDeadline = useEffectEvent(() => boardMembershipDeadline);
  const canPrepare = useCallback(() => {
    const active = check?.getSnapshot();
    return Boolean(
      active &&
      active.expires > Date.now() &&
      (supporterSession && isCurrentSupporterSession
        ? isCurrentSupporterSession(supporterSession)
        : isCurrentAccountRequest(generation) && isConfirmedSession?.(user) === true),
    );
  }, [check, generation, isConfirmedSession, isCurrentSupporterSession, supporterSession, user]);

  useEffect(() => {
    const current = () =>
      isCurrentAccountRequest(generation) && isConfirmedSession?.(user) === true;
    if (!confirmed || !current()) return;
    if (!sessionViewerRef) {
      recheckSupporterSession?.();
      return;
    }
    return check?.connect({
      boardDeadline: () => boardDeadline(),
      current,
      canRecheck: () => canRecheck(),
      acceptSession: () => acceptSession(),
    });
  }, [
    check,
    confirmed,
    generation,
    isConfirmedSession,
    page,
    recheckSupporterSession,
    sessionViewerRef,
    user,
  ]);

  useEffect(() => {
    check?.reschedule();
  }, [check, recheckWhileVisible, boardMembershipDeadline]);

  const currentSnapshot =
    check &&
    isCurrentAccountRequest(generation) &&
    // eslint-disable-next-line react/purity -- タイマーが遅れた場合も期限切れの表示を防ぎます。
    (!snapshot || snapshot.expires > Date.now())
      ? snapshot
      : null;
  return { snapshot: currentSnapshot, canPrepare };
}

export function useActiveSupporterMembership(
  options?: Parameters<typeof useSupporterMembershipCheck>[0],
): SupporterMembership | null {
  return useSupporterMembershipCheck(options).snapshot?.membership ?? null;
}
