import { fourShogiRulesPath } from "@tetraboard/protocol/games";
import { findPublicLegalPage } from "@tetraboard/protocol/legal-pages";
import { NotificationProvider } from "../notifications/NotificationProvider";
import { GuestMergeConfirmation } from "./GuestAccountControls";
import { accountPrivacyEvent } from "./accountPrivacy";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Navigate, Outlet, useLocation, useNavigationType } from "react-router";
import { publicPlayerPagePathPattern, type AccountProfile } from "@tetraboard/protocol";
import {
  accountRequestGeneration,
  advanceAccountRequestGeneration,
  type AccountRecoveryResult,
} from "./accountRequestScope";
import { OwnAvatarFrameProvider } from "./OwnAvatarFrameProvider";
import { AccountContext } from "./useAccount";
import { readAccountSession } from "./accountApi";
import { RegistrationCompletion } from "./RegistrationCompletion";
import { BadgeNotificationProvider } from "../badges/BadgeNotificationProvider";
import { LastLobbyGameTracker } from "../../shared/ui/AppNavigation";
import { boardPagePathPattern, isGameViewPath } from "../../shared/siteNavigation";
function accountIdentity(user: AccountProfile | null) {
  return user?.profileId ?? user?.username ?? null;
}

const AccountSettingsReturn = lazy(async () => ({
  default: (await import("./AccountSettingsReturn")).AccountSettingsReturn,
}));

export function AccountLayout() {
  const [state, setState] = useState<{
    user: AccountProfile | null;
    loading: boolean;
    error: string | null;
    pendingSource: string | null;
    generation: number;
    sessionViewerRef?: string;
    identityGeneration: number;
    sessionLost: boolean;
  }>({
    user: null,
    loading: true,
    error: null,
    pendingSource: null,
    generation: accountRequestGeneration(),
    identityGeneration: accountRequestGeneration(),
    sessionLost: false,
  });
  const userRef = useRef<AccountProfile | null>(null);
  const confirmed = useRef(false);
  const signingOut = useRef(false);
  const supporterRecheckUsed = useRef(false);
  const supportsFrameSession = useRef(false);
  const version = useRef(0);
  const active = useRef<{
    controller: AbortController;
    promise: Promise<AccountRecoveryResult>;
  } | null>(null);
  const recovery = useRef<{ generation: number; promise: Promise<AccountRecoveryResult> } | null>(
    null,
  );
  const location = useLocation();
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
  const confirm = useCallback(
    (user: AccountProfile | null, preserveSessionLoss: boolean, sessionViewerRef?: string) => {
      const sessionLost = preserveSessionLoss && Boolean(userRef.current && !user);
      userRef.current = user;
      confirmed.current = true;
      if (sessionViewerRef) supportsFrameSession.current = true;
      const generation = advanceAccountRequestGeneration();
      setState((previous) => ({
        user,
        sessionViewerRef,
        loading: false,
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
  const verify = useCallback(
    (source?: string) => {
      if (signingOut.current)
        return Promise.resolve<AccountRecoveryResult>({
          status: "stale",
          generation: accountRequestGeneration(),
        });
      const current = ++version.current;
      active.current?.controller.abort();
      const controller = new AbortController();
      confirmed.current = false;
      setState((previous) => ({
        ...previous,
        loading: true,
        sessionViewerRef: undefined,
        pendingSource: source ?? null,
        error: source ? previous.error : null,
      }));
      const promise = (async (): Promise<AccountRecoveryResult> => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let onAbort: (() => void) | undefined;
        try {
          const stopped = new Promise<never>((_, reject) => {
            onAbort = () => reject(new DOMException("Session request canceled", "AbortError"));
            controller.signal.addEventListener("abort", onAbort, { once: true });
            timer = setTimeout(() => controller.abort(), 10000);
          });
          const { user, viewerRef } = await Promise.race([
            readAccountSession(controller.signal),
            stopped,
          ]);
          if (current !== version.current)
            return { status: "stale", generation: accountRequestGeneration() };
          const generation = confirm(user, true, viewerRef);
          return { status: user ? "authenticated" : "signed-out", generation };
        } catch {
          if (current !== version.current)
            return { status: "stale", generation: accountRequestGeneration() };
          setState((previous) => ({
            ...previous,
            loading: false,
            pendingSource: null,
            error: "ログイン状態を確認できません。再試行してください。",
          }));
          return { status: "unavailable", generation: accountRequestGeneration() };
        } finally {
          clearTimeout(timer);
          if (onAbort) controller.signal.removeEventListener("abort", onAbort);
          if (active.current?.controller === controller) active.current = null;
        }
      })();
      active.current = { controller, promise };
      return promise;
    },
    [confirm],
  );
  const update = useCallback(
    (user: AccountProfile | null, source?: "profile-save") => {
      version.current++;
      active.current?.controller.abort();
      recovery.current = null;
      supporterRecheckUsed.current = false;
      signingOut.current = false;
      confirm(user, false);
      if (source === "profile-save" && user && !user.isGuest && supportsFrameSession.current)
        void verify("supporter-session");
    },
    [confirm, verify],
  );
  const refresh = useCallback(
    async (source?: string) => {
      if (source !== "supporter-session") supporterRecheckUsed.current = false;
      recovery.current = null;
      await verify(source);
    },
    [verify],
  );
  const beginSignOut = useCallback(() => {
    signingOut.current = true;
    confirmed.current = false;
    version.current++;
    active.current?.controller.abort();
    recovery.current = null;
    const generation = advanceAccountRequestGeneration();
    setState((previous) => ({ ...previous, sessionViewerRef: undefined, generation }));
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
      if (result.status === "unavailable" && recovery.current === entry) recovery.current = null;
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
    const onFocus = () => void refresh();
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      // 復元前の認証世代の応答は、本人の再確認を待たずに無効にします。
      advanceAccountRequestGeneration();
      void refresh();
    };
    const onPrivacy = () => {
      if (userRef.current) void refresh("privacy");
    };
    window.addEventListener(accountPrivacyEvent, onPrivacy);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onPageShow);
    const requests = version;
    const session = confirmed;
    return () => {
      requests.current++;
      session.current = false;
      active.current?.controller.abort();
      recovery.current = null;
      advanceAccountRequestGeneration();
      window.removeEventListener(accountPrivacyEvent, onPrivacy);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [refresh]);
  const content =
    state.user &&
    !state.user.profileCompleted &&
    !supporterCheckoutReturn &&
    !accountSettings &&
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
        refresh,
        update,
        recoverUnauthorized,
        isConfirmedSession,
        beginSignOut,
        recheckSupporterSession,
        acceptSupporterSession,
      }}
    >
      <OwnAvatarFrameProvider>
        <LastLobbyGameTracker />
        <GuestMergeConfirmation />
        <NotificationProvider>
          <BadgeNotificationProvider>
            <div
              className={
                isGameViewPath(location.pathname)
                  ? "contents"
                  : "[@media(max-width:767px)]:pb-[calc(64px+env(safe-area-inset-bottom))]"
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
