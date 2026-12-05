import { useCallback, useEffect, useEffectEvent, useMemo, useSyncExternalStore } from "react";
import type { SupporterMembership } from "@tetraboard/protocol";
import { accountRequestGeneration, isCurrentAccountRequest } from "../account/accountRequestScope";
import { useAccount, type BoardHistory, type SupporterSession } from "../account/useAccount";
import {
  boardHistoryMembershipDeadline,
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
  boardHistory: () => BoardHistory | undefined;
  current: () => boolean;
  canRecheck: () => boolean;
  acceptSession: () => void;
};

function createMembershipCheck(session: SupporterSession) {
  const observers = new Set<Observer>();
  const listeners = new Set<() => void>();
  let snapshot: Snapshot;
  let request:
    | { controller: AbortController; periodic: boolean; timeout: ReturnType<typeof setTimeout> }
    | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let recheckAt = Infinity;

  function publish(next: Snapshot) {
    if (next !== undefined) finishSupporterFocusRecheck(session);
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function cancelRequest() {
    if (!request) return;
    const { controller, timeout } = request;
    request = undefined;
    clearTimeout(timeout);
    controller.abort();
  }

  function canRecheck() {
    return (
      document.visibilityState === "visible" &&
      [...observers].some((observer) => observer.current() && observer.canRecheck())
    );
  }

  function schedule() {
    clearTimeout(timer);
    if (observers.size === 0) return;
    const recheckDelay = !request && canRecheck() ? recheckAt - performance.now() : Infinity;
    const expiryDelay = snapshot ? snapshot.expires - Date.now() : Infinity;
    const delay = Math.min(expiryDelay, recheckDelay);
    if (Number.isFinite(delay)) {
      timer = setTimeout(
        () => {
          if (snapshot && snapshot.expires <= Date.now()) void check();
          else if (!request && canRecheck() && recheckAt <= performance.now()) void check(true);
          else schedule();
        },
        Math.min(Math.max(0, delay), maximumTimerDelay),
      );
    }
  }

  async function check(periodic = false) {
    if (snapshot && snapshot.expires <= Date.now()) {
      publish(null);
      recheckAt = Infinity;
      cancelRequest();
    }
    const observer = [...observers].find((candidate) => candidate.current());
    if (request || !observer) return;

    const startedAt = performance.now();
    const history = observer.boardHistory();
    const historyDeadline = boardHistoryMembershipDeadline(history);
    const deadline = Math.min(startedAt + membershipRequestTimeoutMs, historyDeadline ?? Infinity);
    const finishHistoryCheck = () => {
      if (historyDeadline !== undefined && history) history.membership.finished = true;
    };
    if (startedAt >= deadline) {
      finishHistoryCheck();
      recheckAt = Infinity;
      publish(null);
      schedule();
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    const timeout = setTimeout(() => {
      cancelRequest();
      if (observer.current() && (!periodic || canRecheck())) {
        finishHistoryCheck();
        recheckAt = Infinity;
        publish(null);
      }
      schedule();
    }, deadline - startedAt);
    request = { controller, periodic, timeout };
    schedule();

    const membership = await readSupporterMembership(signal).catch(() => null);
    if (signal.aborted) return;
    clearTimeout(timeout);
    request = undefined;
    if (!observer.current() || (periodic && !canRecheck())) {
      schedule();
      return;
    }

    finishHistoryCheck();
    if (performance.now() < deadline && membership?.viewerRef === session.viewerRef) {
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
}: { page?: string; recheckWhileVisible?: boolean } = {}) {
  const {
    user,
    loading,
    error,
    generation = accountRequestGeneration(),
    sessionViewerRef,
    supporterSession,
    boardHistory,
    isCurrentSupporterSession,
    isConfirmedSession,
    recheckSupporterSession,
    acceptSupporterSession,
  } = useAccount();
  const confirmed =
    user && !user.isGuest && !loading && !error && isConfirmedSession?.(user) === true;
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
  const currentBoardHistory = useEffectEvent(() => boardHistory);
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
      boardHistory: () => currentBoardHistory(),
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
  }, [check, recheckWhileVisible]);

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
