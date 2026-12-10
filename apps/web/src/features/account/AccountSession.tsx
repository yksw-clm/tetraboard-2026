import { fourShogiRulesPath, practiceGameForPath } from "@tetraboard/protocol/games";
import { findPublicLegalPage } from "@tetraboard/protocol/legal-pages";
import { NotificationProvider } from "../notifications/NotificationProvider";
import { GuestMergeConfirmation } from "./GuestAccountControls";
import { accountPrivacyEvent } from "./accountPrivacy";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { ToastQueue } from "@heroui/react";
import { matchPath, Navigate, Outlet, useLocation, useNavigationType } from "react-router";
import { publicPlayerPagePathPattern, type AccountProfile } from "@tetraboard/protocol";
import {
  accountRequestGeneration,
  advanceAccountRequestGeneration,
  StaleAccountRequestError,
  type AccountRecoveryResult,
} from "./accountRequestScope";
import { OwnAvatarFrameProvider } from "./OwnAvatarFrameProvider";
import {
  AccountContext,
  type BoardFocusRecheck,
  type BoardHistory,
  type SessionFocusRecheck,
  type SupporterSession,
} from "./useAccount";
import {
  accountCommunicationError,
  accountSessionTimeoutMs,
  readAccountSessionWithTimeout,
  type ReadRoomEntrySession,
} from "./accountApi";
import { RegistrationCompletion } from "./RegistrationCompletion";
import { BadgeNotificationProvider } from "../badges/BadgeNotificationProvider";
import { LastLobbyGameTracker } from "../../shared/ui/AppNavigation";
import { boardPagePathPattern, isGameViewPath } from "../../shared/siteNavigation";
import type { AppToastContent } from "../../shared/ui/appToastContext";
import { createFetchStore } from "../../shared/fetchStore";
import type { LobbyGameRatings } from "@tetraboard/protocol/general-lobby";
import {
  beginSupporterFocusRecheck,
  finishSupporterFocusRecheck,
} from "../supporter/supporterMembershipRecheck";

const accountReturnIntervalMs = 60_000;

function accountIdentity(user: AccountProfile | null) {
  return user?.profileId ?? user?.username ?? null;
}

type RoomEntrySession = Readonly<{
  profileId: string;
  username: AccountProfile["username"];
  reference: string;
  guest: boolean;
}>;
type FocusRechecks = { account: SessionFocusRecheck; board: BoardFocusRecheck };
type SessionNotice = { identity: string | null };
type SessionCheckReason = "focus" | "history" | "profile-reconnect";

function matchesRoomEntrySession(
  session: RoomEntrySession | undefined,
  user: AccountProfile | null,
  reference: string | undefined,
) {
  return (
    session &&
    session.profileId === user?.profileId &&
    session.username === user.username &&
    session.reference === reference &&
    session.guest === Boolean(user?.isGuest)
  );
}

const AccountSettingsReturn = lazy(async () => ({
  default: (await import("./AccountSettingsReturn")).AccountSettingsReturn,
}));

export function AccountLayout() {
  const [state, setState] = useState<{
    user: AccountProfile | null;
    loading: boolean;
    revalidating: boolean;
    focusCheckFailed?: boolean;
    error: string | null;
    pendingSource: string | null;
    generation: number;
    profileReconnectPending?: boolean;
    sessionViewerRef?: string;
    // 認証の再確認中も、直近の応答で確定した取得先の区切りを保持します。
    readSessionRef?: string;
    supporterSession?: SupporterSession;
    sessionFocusRecheck?: SessionFocusRecheck;
    boardFocusRecheck?: BoardFocusRecheck;
    boardHistory?: BoardHistory & { locationKey: string };
    roomEntrySessionChanged?: boolean;
    identityGeneration: number;
    sessionLost: boolean;
  }>({
    user: null,
    loading: true,
    revalidating: false,
    error: null,
    pendingSource: null,
    generation: accountRequestGeneration(),
    identityGeneration: accountRequestGeneration(),
    sessionLost: false,
  });
  const lobbyRatingsKey = JSON.stringify([
    accountIdentity(state.user),
    Boolean(state.user && !state.user.isGuest),
    state.readSessionRef,
  ]);
  const lobbyRatingsStore = useMemo(
    () => createFetchStore<LobbyGameRatings>(lobbyRatingsKey),
    [lobbyRatingsKey],
  );
  useLayoutEffect(() => () => lobbyRatingsStore.reset(), [lobbyRatingsStore]);
  useLayoutEffect(() => {
    if (state.loading || state.error) lobbyRatingsStore.cancel();
  }, [lobbyRatingsStore, state.loading, state.error]);
  const userRef = useRef<AccountProfile | null>(null);
  const lastSessionConfirmedAt = useRef<number>(undefined);
  const sessionChannel = useRef<BroadcastChannel>(undefined);
  const pendingSessionNotice = useRef<SessionNotice>(undefined);
  const [toastQueue] = useState(() => new ToastQueue<AppToastContent>());
  const sessionRefs = useRef<{ viewerRef?: string; roomEntryRef?: string }>({});
  const supporterSessionRef = useRef<SupporterSession>(undefined);
  const roomEntrySessionRef = useRef<RoomEntrySession>(undefined);
  const confirmed = useRef(false);
  const signingOut = useRef(false);
  const supporterRecheckUsed = useRef(false);
  const supportsFrameSession = useRef(false);
  const version = useRef(0);
  const entryOperation = useRef(0);
  const active = useRef<{
    controller: AbortController;
    promise: Promise<AccountRecoveryResult>;
    reason?: SessionCheckReason;
    sessionFocusRecheck?: SessionFocusRecheck;
    notice?: SessionNotice;
    operationWaiting?: boolean;
  } | null>(null);
  const offline = useRef(navigator.onLine === false);
  const interruptedCheck = useRef<number>(undefined);
  const recovery = useRef<{ generation: number; promise: Promise<AccountRecoveryResult> } | null>(
    null,
  );
  const location = useLocation();
  const boardHistory =
    state.boardHistory?.locationKey === location.key ? state.boardHistory : undefined;
  if (state.boardHistory && !boardHistory) setState({ ...state, boardHistory: undefined });
  const currentLocationKey = useEffectEvent(() => location.key);
  const onAccountProfile = useEffectEvent(() => Boolean(matchPath("/account", location.pathname)));
  const navigationType = useNavigationType();
  useLayoutEffect(() => {
    if (navigationType === "PUSH" && location.state?.scrollToTop === true) window.scrollTo(0, 0);
  }, [location, navigationType]);
  const params = new URLSearchParams(location.search);
  const guestMergePending = params.has("guestMerge");
  const accountSettings = location.pathname.replace(/\/$/, "") === "/account/settings";
  const supporterCheckoutReturn =
    location.pathname.replace(/\/$/, "") === "/account" &&
    (params.has("supporter") || location.state?.supporterCheckoutReturn === true);
  const publishSession = useCallback((user: AccountProfile | null) => {
    sessionChannel.current?.postMessage(accountIdentity(user));
  }, []);
  const recordSessionCheck = useCallback(
    (user: AccountProfile | null) => {
      lastSessionConfirmedAt.current = Date.now();
      publishSession(user);
    },
    [publishSession],
  );
  const reportInterruptedOperation = useCallback(() => {
    toastQueue.add(
      { title: accountCommunicationError, description: null, polite: true },
      { timeout: 5000 },
    );
  }, [toastQueue]);
  const confirm = useCallback(
    (
      user: AccountProfile | null,
      preserveSessionLoss: boolean,
      {
        viewerRef: sessionViewerRef,
        roomEntryRef,
      }: { viewerRef?: string; roomEntryRef?: string } = {},
      roomEntry = false,
      focusRechecks?: FocusRechecks,
      background = false,
    ) => {
      const previousUser = userRef.current;
      const sameSession =
        background &&
        confirmed.current &&
        Boolean(previousUser) === Boolean(user) &&
        previousUser?.profileId === user?.profileId &&
        previousUser?.username === user?.username &&
        Boolean(previousUser?.isGuest) === Boolean(user?.isGuest) &&
        sessionRefs.current.viewerRef === sessionViewerRef &&
        sessionRefs.current.roomEntryRef === roomEntryRef;
      // セッション応答のプロフィールはスキーマで項目の順序がそろっています。
      if (sameSession && JSON.stringify(user) === JSON.stringify(previousUser)) user = previousUser;
      const sessionLost = preserveSessionLoss && Boolean(previousUser && !user);
      userRef.current = user;
      sessionRefs.current = { viewerRef: sessionViewerRef, roomEntryRef };
      confirmed.current = true;
      if (sessionViewerRef) supportsFrameSession.current = true;
      const previousSession = supporterSessionRef.current;
      const profileId = user?.profileId;
      if (!matchesRoomEntrySession(roomEntrySessionRef.current, user, roomEntryRef)) {
        roomEntrySessionRef.current =
          user && profileId && roomEntryRef
            ? {
                profileId,
                username: user.username,
                reference: roomEntryRef,
                guest: Boolean(user.isGuest),
              }
            : undefined;
      }
      const supporterSession =
        user && !user.isGuest && profileId && sessionViewerRef
          ? previousSession?.profileId === profileId &&
            previousSession.viewerRef === sessionViewerRef
            ? previousSession
            : { profileId, viewerRef: sessionViewerRef }
          : undefined;
      supporterSessionRef.current = supporterSession;
      const roomEntrySessionChanged =
        roomEntry &&
        Boolean(previousUser) &&
        (previousSession !== supporterSession ||
          accountIdentity(previousUser) !== accountIdentity(user));
      const generation = sameSession
        ? accountRequestGeneration()
        : advanceAccountRequestGeneration();
      setState((previous) => ({
        user,
        sessionViewerRef,
        readSessionRef: sessionViewerRef,
        supporterSession,
        sessionFocusRecheck:
          supporterSession && previousSession === supporterSession
            ? focusRechecks?.account
            : undefined,
        boardFocusRecheck:
          supporterSession && previousSession === supporterSession
            ? (focusRechecks?.board ?? (roomEntry ? previous.boardFocusRecheck : undefined))
            : undefined,
        boardHistory: previous.boardHistory,
        roomEntrySessionChanged,
        loading: false,
        revalidating: false,
        error: null,
        pendingSource: null,
        generation,
        identityGeneration:
          accountIdentity(previous.user) === accountIdentity(user)
            ? previous.identityGeneration
            : generation,
        sessionLost: sessionLost || (preserveSessionLoss && !user && previous.sessionLost),
      }));
      return generation;
    },
    [],
  );
  const isConfirmedSession = useCallback(
    (user: AccountProfile | null) => confirmed.current && user === userRef.current,
    [],
  );
  const isCurrentSupporterSession = useCallback(
    (session: SupporterSession) =>
      confirmed.current &&
      active.current?.reason !== "focus" &&
      supporterSessionRef.current === session,
    [],
  );
  const roomEntryScope = useCallback(() => {
    const generation = accountRequestGeneration();
    const operation = entryOperation.current;
    const session = roomEntrySessionRef.current;
    const sameEntry = () => operation === entryOperation.current && !signingOut.current;
    return {
      isCurrent: () =>
        sameEntry() &&
        confirmed.current &&
        (session
          ? roomEntrySessionRef.current === session
          : generation === accountRequestGeneration()),
      pendingFocus: () => {
        const pending = active.current;
        if (!sameEntry() || roomEntrySessionRef.current !== session || pending?.reason !== "focus")
          return;
        pending.operationWaiting = true;
        return pending.promise;
      },
    };
  }, []);
  const waitForSession = useCallback((generation: number | undefined) => {
    const isCurrent = () => generation === accountRequestGeneration() && !signingOut.current;
    if (!isCurrent()) return Promise.resolve(false);
    if (active.current?.reason !== "focus") return;
    return (async () => {
      while (isCurrent() && active.current?.reason === "focus") {
        active.current.operationWaiting = true;
        const result = await active.current.promise;
        if (
          result.status === "unavailable" ||
          (result.status === "stale" && active.current?.reason !== "focus")
        )
          return false;
      }
      return isCurrent() && confirmed.current;
    })();
  }, []);
  const verify = useCallback(
    (source?: string, reason?: SessionCheckReason) => {
      if (signingOut.current)
        return Promise.resolve<AccountRecoveryResult>({
          status: "stale",
          generation: accountRequestGeneration(),
        });
      const current = ++version.current;
      const previous = active.current;
      const notice = pendingSessionNotice.current;
      previous?.controller.abort();
      const controller = new AbortController();
      const background = reason === "focus";
      const previousSession = supporterSessionRef.current;
      let focusRechecks: FocusRechecks | undefined;
      if (background && previousSession) {
        const deadline = performance.now() + accountSessionTimeoutMs;
        const pendingFocus = previous?.sessionFocusRecheck;
        focusRechecks = {
          account:
            pendingFocus?.session === previousSession
              ? pendingFocus
              : { session: previousSession, deadline },
          board: beginSupporterFocusRecheck(previousSession, deadline),
        };
      }
      const sessionFocusRecheck = focusRechecks?.account;
      if (!background) {
        confirmed.current = false;
        entryOperation.current++;
        supporterSessionRef.current = undefined;
        roomEntrySessionRef.current = undefined;
      }
      setState((previous) => ({
        ...previous,
        ...(background
          ? { revalidating: true }
          : {
              loading: true,
              revalidating: false,
              focusCheckFailed: false,
              profileReconnectPending:
                reason === "profile-reconnect" || previous.profileReconnectPending,
              sessionViewerRef: undefined,
              supporterSession: undefined,
              pendingSource: source ?? null,
              error: source ? previous.error : null,
            }),
        sessionFocusRecheck,
        boardFocusRecheck: focusRechecks?.board,
      }));
      const promise = (async (): Promise<AccountRecoveryResult> => {
        try {
          const { user, ...session } = await readAccountSessionWithTimeout(controller);
          if (current !== version.current)
            return { status: "stale", generation: accountRequestGeneration() };
          const generation = confirm(user, true, session, false, focusRechecks, background);
          const received = pendingSessionNotice.current;
          if (received === notice || received?.identity === accountIdentity(user))
            pendingSessionNotice.current = undefined;
          recordSessionCheck(user);
          return { status: user ? "authenticated" : "signed-out", generation };
        } catch {
          if (current !== version.current)
            return { status: "stale", generation: accountRequestGeneration() };
          entryOperation.current++;
          lastSessionConfirmedAt.current = undefined;
          if (background && previousSession) finishSupporterFocusRecheck(previousSession);
          if (background && active.current?.operationWaiting) reportInterruptedOperation();
          setState((previous) => ({
            ...previous,
            ...(background
              ? { revalidating: false, focusCheckFailed: true }
              : {
                  loading: false,
                  profileReconnectPending: false,
                  pendingSource: null,
                  error: "ログイン状態を確認できません。再試行してください。",
                }),
            sessionFocusRecheck: undefined,
            boardFocusRecheck: undefined,
          }));
          return { status: "unavailable", generation: accountRequestGeneration() };
        } finally {
          if (active.current?.controller === controller) active.current = null;
        }
      })();
      active.current = {
        controller,
        promise,
        reason,
        sessionFocusRecheck,
        notice,
        operationWaiting: background && previous?.reason === "focus" && previous.operationWaiting,
      };
      return promise;
    },
    [confirm, recordSessionCheck, reportInterruptedOperation],
  );
  const confirmRoomEntry = useCallback(
    async (isCurrent?: () => boolean, readSession?: ReadRoomEntrySession) => {
      if (signingOut.current || active.current) return null;
      entryOperation.current++;
      const current = ++version.current;
      const originalSession = roomEntrySessionRef.current;
      const originalScope = roomEntryScope();
      const isActive = () => current === version.current && isCurrent?.() !== false;
      try {
        const { user, ...session } = await (readSession
          ? readSession(() => {
              if (!isActive()) throw new StaleAccountRequestError();
            })
          : readAccountSessionWithTimeout());
        if (!isActive()) {
          if (readSession || !matchesRoomEntrySession(originalSession, user, session.roomEntryRef))
            return null;
          // フォーカス照会の途中で本人確認が途切れた場合、元のセッションは復活しません。
          while (isCurrent?.() !== false) {
            const focus = originalScope.pendingFocus();
            if (!focus) break;
            await focus;
          }
          if (!originalScope.isCurrent() || isCurrent?.() === false) return null;
          return { user: userRef.current, ...originalScope };
        }
        recovery.current = null;
        supporterRecheckUsed.current = !session.viewerRef;
        confirm(user, false, session, true);
        recordSessionCheck(user);
        return { user, ...roomEntryScope() };
      } catch (error) {
        if (!isActive()) return null;
        supporterSessionRef.current = undefined;
        roomEntrySessionRef.current = undefined;
        const generation = advanceAccountRequestGeneration();
        setState((previous) => ({
          ...previous,
          sessionViewerRef: undefined,
          supporterSession: undefined,
          generation,
        }));
        throw error;
      }
    },
    [confirm, recordSessionCheck, roomEntryScope],
  );
  const update = useCallback(
    (user: AccountProfile | null, source?: "profile-save") => {
      if (accountIdentity(user) !== accountIdentity(userRef.current)) {
        lastSessionConfirmedAt.current = undefined;
        publishSession(user);
      }
      version.current++;
      active.current?.controller.abort();
      recovery.current = null;
      supporterRecheckUsed.current = false;
      signingOut.current = false;
      confirm(user, false);
      if (source === "profile-save" && user && !user.isGuest && supportsFrameSession.current)
        void verify("supporter-session");
    },
    [confirm, publishSession, verify],
  );
  const refresh = useCallback(
    async (source?: string, reason?: SessionCheckReason) => {
      if (source !== "supporter-session") supporterRecheckUsed.current = false;
      recovery.current = null;
      await verify(source, reason);
    },
    [verify],
  );
  const beginSignOut = useCallback(() => {
    signingOut.current = true;
    confirmed.current = false;
    supporterSessionRef.current = undefined;
    roomEntrySessionRef.current = undefined;
    version.current++;
    active.current?.controller.abort();
    recovery.current = null;
    const generation = advanceAccountRequestGeneration();
    setState((previous) => ({
      ...previous,
      revalidating: false,
      sessionViewerRef: undefined,
      supporterSession: undefined,
      sessionFocusRecheck: undefined,
      boardFocusRecheck: undefined,
      generation,
    }));
    return () => {
      signingOut.current = false;
      void refresh();
    };
  }, [refresh]);
  const recheckSupporterSession = useCallback(() => {
    if (!confirmed.current || supporterRecheckUsed.current) return false;
    supporterRecheckUsed.current = true;
    void refresh("supporter-session");
    return true;
  }, [refresh]);
  const acceptSupporterSession = useCallback(() => {
    supporterRecheckUsed.current = false;
  }, []);
  const recoverUnauthorized = useCallback(
    async (generation: number): Promise<AccountRecoveryResult> => {
      const existing = recovery.current;
      if (existing?.generation === generation) {
        const result = await existing.promise;
        return result.generation === accountRequestGeneration()
          ? result
          : { status: "stale", generation: accountRequestGeneration() };
      }
      if (generation !== accountRequestGeneration())
        return { status: "stale", generation: accountRequestGeneration() };
      const identity = accountIdentity(userRef.current);
      const promise = (active.current?.promise ?? verify("unauthorized")).then(
        (result): AccountRecoveryResult => {
          if (
            result.generation !== accountRequestGeneration() ||
            (result.status === "authenticated" && identity !== accountIdentity(userRef.current))
          )
            return { status: "stale", generation: accountRequestGeneration() };
          return result;
        },
      );
      const entry = { generation, promise };
      recovery.current = entry;
      const result = await promise;
      if (result.generation === generation && recovery.current === entry) recovery.current = null;
      if (
        result.generation !== accountRequestGeneration() ||
        (result.status === "authenticated" && identity !== accountIdentity(userRef.current))
      )
        return { status: "stale", generation: accountRequestGeneration() };
      return result;
    },
    [verify],
  );
  useEffect(() => {
    // 外部のセッション取得結果を画面へ同期します。
    // eslint-disable-next-line react/set-state-in-effect
    void refresh();
    const onOffline = () => {
      offline.current = true;
      lastSessionConfirmedAt.current = undefined;
      if (!onAccountProfile()) return;
      const pending = active.current;
      if (pending) {
        interruptedCheck.current = ++version.current;
        entryOperation.current++;
        active.current = null;
        pending.controller.abort();
        if (pending.operationWaiting) reportInterruptedOperation();
      }
      setState((previous) => ({
        ...previous,
        revalidating: false,
        focusCheckFailed: previous.focusCheckFailed || pending?.reason === "focus",
        profileReconnectPending: true,
      }));
    };
    const onOnline = () => {
      if (!offline.current) return;
      offline.current = false;
      // 別画面に移った場合も、切断で中止した本人確認は完了させます。
      const resumeInterrupted = interruptedCheck.current === version.current;
      interruptedCheck.current = undefined;
      if (onAccountProfile() || resumeInterrupted) {
        void refresh(undefined, "profile-reconnect");
      } else {
        setState((previous) =>
          previous.profileReconnectPending
            ? { ...previous, profileReconnectPending: false }
            : previous,
        );
      }
    };
    const onFocus = () => {
      if (document.visibilityState === "hidden") return;
      if (active.current && active.current.reason !== "focus") return;
      if (offline.current && onAccountProfile()) {
        if (navigator.onLine !== false) onOnline();
        return;
      }
      const notice = pendingSessionNotice.current;
      if (active.current && active.current.notice === notice) return;
      const confirmedAt = lastSessionConfirmedAt.current;
      if (!notice && confirmedAt !== undefined) {
        const elapsed = Date.now() - confirmedAt;
        if (elapsed >= 0 && elapsed < accountReturnIntervalMs) return;
      }
      void refresh(undefined, "focus");
    };
    const onVisibility = () => {
      if (pendingSessionNotice.current) onFocus();
    };
    const onSessionNotice = ({ data }: MessageEvent<unknown>) => {
      if (data !== null && (typeof data !== "string" || !data)) return;
      const notice = pendingSessionNotice.current;
      if (data === (notice ? notice.identity : accountIdentity(userRef.current))) return;
      pendingSessionNotice.current = { identity: data };
      const pending = active.current;
      if (pending && pending.reason !== "focus") void pending.promise.then(onVisibility);
      else onVisibility();
    };
    const closeChannel = () => {
      sessionChannel.current?.close();
      sessionChannel.current = undefined;
    };
    const openChannel = () => {
      closeChannel();
      try {
        sessionChannel.current = new BroadcastChannel("tetraboard:account-session");
        sessionChannel.current.onmessage = onSessionNotice;
      } catch {
        // タブ間通信を使えない場合は、復帰時の間隔だけで確認します。
      }
    };
    const onPageHide = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      // 開いたままの通信路は、ブラウザーによっては履歴キャッシュを妨げます。
      closeChannel();
      const locationKey = currentLocationKey();
      // 履歴キャッシュに入る前に盤の描画を同期的に置き換えます。
      flushSync(() =>
        setState((previous) => ({
          ...previous,
          boardHistory: { locationKey, hidden: true },
        })),
      );
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      openChannel();
      const locationKey = currentLocationKey();
      // 復元前の認証世代の応答は、本人の再確認を待たずに無効にします。
      flushSync(() => {
        advanceAccountRequestGeneration();
        setState((previous) => ({
          ...previous,
          boardHistory: { locationKey, hidden: false },
        }));
        void refresh(undefined, "history");
      });
    };
    const onPrivacy = () => {
      if (userRef.current) void refresh("privacy");
    };
    openChannel();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(accountPrivacyEvent, onPrivacy);
    window.addEventListener("focus", onFocus);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    const requests = version;
    const session = confirmed;
    return () => {
      closeChannel();
      pendingSessionNotice.current = undefined;
      document.removeEventListener("visibilitychange", onVisibility);
      requests.current++;
      session.current = false;
      active.current?.controller.abort();
      recovery.current = null;
      advanceAccountRequestGeneration();
      window.removeEventListener(accountPrivacyEvent, onPrivacy);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [refresh, reportInterruptedOperation]);
  const practicing = practiceGameForPath(location.pathname) !== undefined;
  const content =
    state.user &&
    !state.user.profileCompleted &&
    !supporterCheckoutReturn &&
    !accountSettings &&
    !practicing &&
    location.pathname !== "/account/setup" &&
    location.pathname !== "/" &&
    !findPublicLegalPage(location.pathname) &&
    !["/account/deletion", "/how-to-play", "/how-to-play/", "/supporter", "/supporter/"].includes(
      location.pathname,
    ) &&
    location.pathname !== "/feedback" &&
    location.pathname.replace(/\/$/, "") !== fourShogiRulesPath &&
    !/^\/tournaments\/[1-9]\d*\/?$/.test(location.pathname) &&
    !boardPagePathPattern.test(location.pathname) &&
    !/^\/updates(?:\/[^/]+)?\/?$/.test(location.pathname) &&
    !/^\/matches\/[^/]+\/?$/.test(location.pathname) &&
    !publicPlayerPagePathPattern.test(location.pathname) &&
    !(
      location.pathname === "/login" &&
      new URLSearchParams(location.search).get("destination") === "admin"
    ) ? (
      <Navigate to={guestMergePending ? "/account/setup?guestMerge=1" : "/account/setup"} replace />
    ) : !supporterCheckoutReturn &&
      (location.pathname === "/account" || location.pathname === "/account/setup") ? (
      <RegistrationCompletion
        key={
          location.state?.supporterSetupDeclined === true ? "supporter-setup-declined" : undefined
        }
        guestMergePending={guestMergePending}
        generation={state.generation}
        enabled={Boolean(
          state.user?.profileCompleted &&
          !state.user.isGuest &&
          !guestMergePending &&
          !state.loading &&
          !state.error,
        )}
      >
        <Outlet />
      </RegistrationCompletion>
    ) : (
      <Outlet />
    );
  return (
    <AccountContext.Provider
      value={{
        ...state,
        boardHistory,
        lobbyRatingsStore,
        refresh,
        update,
        confirmRoomEntry,
        roomEntryScope,
        waitForSession,
        recoverUnauthorized,
        isConfirmedSession,
        isCurrentSupporterSession,
        beginSignOut,
        recheckSupporterSession,
        acceptSupporterSession,
      }}
    >
      <OwnAvatarFrameProvider>
        <LastLobbyGameTracker />
        {!practicing && <GuestMergeConfirmation />}
        <NotificationProvider>
          <BadgeNotificationProvider enabled={!practicing} toastQueue={toastQueue}>
            <div
              className={
                isGameViewPath(location.pathname)
                  ? "contents"
                  : "pb-[var(--app-mobile-nav-space,0px)] [@media(max-width:767px)]:[--app-mobile-nav-space:calc(64px+env(safe-area-inset-bottom))]"
              }
            >
              {location.pathname === "/account" && params.has("linkResult") ? (
                <Suspense fallback={null}>
                  <AccountSettingsReturn>{content}</AccountSettingsReturn>
                </Suspense>
              ) : (
                content
              )}
            </div>
          </BadgeNotificationProvider>
        </NotificationProvider>
      </OwnAvatarFrameProvider>
    </AccountContext.Provider>
  );
}
