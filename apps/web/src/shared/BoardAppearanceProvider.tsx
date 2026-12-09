import { useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { GameId } from "@tetraboard/protocol/games";
import { useLocation } from "react-router";
import { AccountContext, useAccount, type SupporterSession } from "../features/account/useAccount";
import {
  accountRequestGeneration,
  isCurrentAccountRequest,
} from "../features/account/accountRequestScope";
import { membershipRequestTimeoutMs } from "../features/supporter/supporterMembershipRecheck";
import type { BoardAppearanceFamily } from "./boardAppearance";
import { boardAppearanceFamily } from "./boardAppearanceFamily";
import { useSavedBoardAppearance } from "./boardAppearanceSettings";
import { BoardAppearanceSettingsContext } from "./boardAppearanceSettingsContext";
import {
  BoardAppearanceDisplayContext,
  boardAppearanceVerification,
  loadBoardAppearanceVerification,
  type BoardAppearanceDisplay,
  type VerifiedBoardAppearance,
} from "./useBoardAppearanceSettings";

const ignoreSelection = () => {};

export function BoardAppearanceProvider({
  game,
  page,
  children,
}: {
  game: GameId;
  page: string;
  children: ReactNode;
}) {
  const account = useContext(AccountContext);
  const family = boardAppearanceFamily(game);
  return account && family ? (
    <AccountBoardAppearance family={family} page={page} game={game}>
      {children}
    </AccountBoardAppearance>
  ) : (
    children
  );
}

function AccountBoardAppearance({
  family,
  page,
  game,
  children,
}: {
  family: BoardAppearanceFamily;
  page: string;
  game: GameId;
  children: ReactNode;
}) {
  const {
    user,
    generation = accountRequestGeneration(),
    sessionViewerRef,
    supporterSession,
    boardFocusRecheck,
    boardHistory,
    roomEntrySessionChanged,
    loading,
    revalidating,
    focusCheckFailed,
    error,
    isConfirmedSession,
  } = useAccount();
  const confirmed = Boolean(
    user && !user.isGuest && !loading && !error && isConfirmedSession?.(user) === true,
  );
  const fallbackScope = useMemo(
    () => ({ user, generation, sessionViewerRef, confirmed }),
    [user, generation, sessionViewerRef, confirmed],
  );
  const scope = supporterSession ?? fallbackScope;
  const { pathname } = useLocation();
  const view = useMemo(
    () => ({ pathname, page, game, boardHistory }),
    [pathname, page, game, boardHistory],
  );
  const [boardVisible, setBoardVisible] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [verification, setVerification] = useState<
    Awaited<ReturnType<typeof loadBoardAppearanceVerification>> | "failed"
  >();
  const [snapshot, setSnapshot] = useState<{
    scope: typeof scope;
    view: typeof view;
    recheck: typeof boardFocusRecheck;
    settings: VerifiedBoardAppearance;
  }>();
  const [applied, setApplied] = useState<{
    session: SupporterSession;
    view: typeof view;
    appearance: BoardAppearanceDisplay;
    expires: number;
  }>();
  const loadedVerification = boardAppearanceVerification(scope);
  const eligible =
    confirmed &&
    !revalidating &&
    !focusCheckFailed &&
    Boolean(user?.profileId) &&
    !boardHistory?.hidden;
  const saved = useSavedBoardAppearance(
    eligible && sessionViewerRef && isCurrentAccountRequest(generation)
      ? (user?.profileId ?? null)
      : null,
    family,
  );
  useEffect(() => {
    if (!eligible || loadedVerification || verification) return;
    let current = true;
    void loadBoardAppearanceVerification(scope).then(
      (module) => {
        if (current) setVerification(module);
      },
      () => {
        if (current) setVerification("failed");
      },
    );
    return () => {
      current = false;
    };
  }, [eligible, loadedVerification, scope, verification]);

  const publish = useCallback(
    (settings: VerifiedBoardAppearance) =>
      setSnapshot({ scope, view, recheck: boardFocusRecheck, settings }),
    [scope, view, boardFocusRecheck],
  );
  const currentSnapshot =
    snapshot?.scope === scope && snapshot.view === view && snapshot.recheck === boardFocusRecheck;
  if (snapshot && !currentSnapshot) setSnapshot(undefined);

  // eslint-disable-next-line react/purity -- タイマーが遅れても期限切れの表示を防ぎます。
  const now = Date.now();
  // eslint-disable-next-line react/purity -- 本人照会をやり直しても最初の照会からの上限を守ります。
  const recheckTime = performance.now();
  const settings =
    eligible &&
    currentSnapshot &&
    isCurrentAccountRequest(generation) &&
    snapshot.settings.expires > now
      ? snapshot.settings
      : null;
  const retained =
    boardFocusRecheck &&
    recheckTime < boardFocusRecheck.deadline &&
    (loading ||
      revalidating ||
      (scope === boardFocusRecheck.session && (settings?.checking ?? true))) &&
    !boardHistory?.hidden &&
    applied?.view === view &&
    applied.session === boardFocusRecheck.session &&
    applied.expires > now
      ? applied
      : undefined;
  const waiting =
    loading ||
    revalidating ||
    ((!roomEntrySessionChanged || boardHistory) &&
      eligible &&
      Boolean(sessionViewerRef) &&
      (saved !== "classic" || boardHistory) &&
      verification !== "failed" &&
      (settings?.pending ?? true));
  const [displayedView, setDisplayedView] = useState<typeof view>();
  if (!waiting && !boardHistory?.hidden && displayedView !== view) setDisplayedView(view);
  const pending = Boolean(boardHistory?.hidden || (waiting && displayedView !== view));
  const displaySession =
    !pending && settings && settings.appearance.selected !== "classic"
      ? supporterSession
      : undefined;
  if (applied && !retained) {
    if (applied.view !== view || applied.session !== displaySession) setApplied(undefined);
    // 盤を表示していない間も、描画済みの外観には最新の資格期限を使います。
    else if (settings && applied.expires !== settings.expires)
      setApplied({ ...applied, expires: settings.expires });
  }
  const reportApplied = useCallback(() => {
    if (
      !displaySession ||
      !settings ||
      isConfirmedSession?.(user) !== true ||
      !isCurrentAccountRequest(generation)
    )
      return;
    setApplied((current) =>
      current?.appearance === settings.appearance && current.view === view
        ? current
        : {
            session: displaySession,
            view,
            appearance: settings.appearance,
            expires: settings.expires,
          },
    );
  }, [displaySession, generation, isConfirmedSession, settings, user, view]);
  useEffect(() => {
    if (!retained || !boardFocusRecheck) return;
    let timer: ReturnType<typeof setTimeout>;
    const remaining = () =>
      Math.min(retained.expires - Date.now(), boardFocusRecheck.deadline - performance.now());
    function scheduleExpiry() {
      timer = setTimeout(
        () => {
          if (remaining() > 0) scheduleExpiry();
          else setApplied((current) => (current === retained ? undefined : current));
        },
        Math.max(0, remaining()),
      );
    }
    scheduleExpiry();
    return () => clearTimeout(timer);
  }, [boardFocusRecheck, retained]);
  const Verify =
    loadedVerification?.default ?? (verification === "failed" ? undefined : verification?.default);
  const [boardWait, setBoardWait] = useState<{
    view: typeof view;
    phase: "verification" | "membership" | "assets";
    deadline: number;
    // 待機の上限を共有する資格照会は、この段階を始めたセッションのものに限ります。
    scope: typeof scope;
  }>();
  const previousPhase = boardWait?.view === view ? boardWait.phase : undefined;
  let phase: NonNullable<typeof boardWait>["phase"] | undefined;
  if (pending || (previousPhase === "membership" && waiting)) {
    if (previousPhase === "assets" || (eligible && settings?.assetsPending)) phase = "assets";
    else if (previousPhase === "membership" || (eligible && Verify)) phase = "membership";
    else if (previousPhase === "verification" || eligible) phase = "verification";
  }
  if (phase !== previousPhase || (boardWait && boardWait.view !== view))
    setBoardWait(
      phase
        ? { view, phase, deadline: recheckTime + membershipRequestTimeoutMs, scope }
        : undefined,
    );

  useEffect(() => {
    if (!boardWait) return;
    const timer = setTimeout(
      () => setDisplayedView(boardWait.view),
      Math.max(0, boardWait.deadline - performance.now()),
    );
    return () => clearTimeout(timer);
  }, [boardWait]);
  const appearance = retained?.appearance ?? settings?.appearance;
  return (
    <BoardAppearanceSettingsContext.Provider
      value={{
        family,
        checking: eligible && verification !== "failed" && (settings?.checking ?? !currentSnapshot),
        profileId: settings?.profileId ?? null,
        select: settings?.select ?? ignoreSelection,
        setBoardVisible,
        setSettingsVisible,
      }}
    >
      <BoardAppearanceDisplayContext.Provider
        value={{
          selected: pending ? "classic" : (appearance?.selected ?? "classic"),
          shogiSprites: pending ? undefined : appearance?.shogiSprites,
          pending,
          reportApplied: displaySession ? reportApplied : undefined,
        }}
      >
        {children}
      </BoardAppearanceDisplayContext.Provider>
      {eligible && Verify && (
        <Verify
          family={family}
          page={page}
          standardShogi={game === "shogi"}
          saved={saved}
          recheckWhileVisible={boardVisible || settingsVisible}
          boardMembershipDeadline={
            boardWait?.phase === "membership" && boardWait.scope === scope
              ? boardWait.deadline
              : undefined
          }
          publish={publish}
        />
      )}
    </BoardAppearanceSettingsContext.Provider>
  );
}
