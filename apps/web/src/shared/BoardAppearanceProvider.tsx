import { useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { GameId } from "@tetraboard/protocol/games";
import { AccountContext, useAccount } from "../features/account/useAccount";
import {
  accountRequestGeneration,
  isCurrentAccountRequest,
} from "../features/account/accountRequestScope";
import type { BoardAppearanceFamily } from "./boardAppearance";
import { boardAppearanceFamily } from "./boardAppearanceFamily";
import { useSavedBoardAppearance } from "./boardAppearanceSettings";
import {
  BoardAppearanceSettingsContext,
  boardAppearanceVerification,
  loadBoardAppearanceVerification,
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
    <AccountBoardAppearance family={family} page={page} standardShogi={game === "shogi"}>
      {children}
    </AccountBoardAppearance>
  ) : (
    children
  );
}

function AccountBoardAppearance({
  family,
  page,
  standardShogi,
  children,
}: {
  family: BoardAppearanceFamily;
  page: string;
  standardShogi: boolean;
  children: ReactNode;
}) {
  const {
    user,
    generation = accountRequestGeneration(),
    sessionViewerRef,
    supporterSession,
    roomEntrySessionChanged,
    loading,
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
  const [boardVisible, setBoardVisible] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [verification, setVerification] = useState<
    Awaited<ReturnType<typeof loadBoardAppearanceVerification>> | "failed"
  >();
  const [snapshot, setSnapshot] = useState<{
    scope: typeof scope;
    family: BoardAppearanceFamily;
    settings: VerifiedBoardAppearance;
  }>();
  const loadedVerification = boardAppearanceVerification(scope);
  const eligible = confirmed && Boolean(user?.profileId);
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
    (settings: VerifiedBoardAppearance) => setSnapshot({ scope, family, settings }),
    [scope, family],
  );
  const settings =
    eligible &&
    snapshot?.scope === scope &&
    snapshot.family === family &&
    isCurrentAccountRequest(generation) &&
    // eslint-disable-next-line react/purity -- 照会タイマーが遅れても期限切れの表示を防ぎます。
    snapshot.settings.expires > Date.now()
      ? snapshot.settings
      : null;
  const waiting =
    loading ||
    (!roomEntrySessionChanged &&
      eligible &&
      Boolean(sessionViewerRef) &&
      saved !== "classic" &&
      verification !== "failed" &&
      (settings?.pending ?? true));
  const [displayedPage, setDisplayedPage] = useState<string>();
  if (!waiting && displayedPage !== page) setDisplayedPage(page);
  const Verify =
    loadedVerification?.default ?? (verification === "failed" ? undefined : verification?.default);
  const assetWait =
    waiting &&
    displayedPage !== page &&
    eligible &&
    (!Verify ? "verification" : settings?.assetsPending ? "assets" : null);
  useEffect(() => {
    if (!assetWait) return;
    const timer = setTimeout(() => setDisplayedPage(page), 10_000);
    return () => clearTimeout(timer);
  }, [assetWait, page]);
  return (
    <BoardAppearanceSettingsContext.Provider
      value={{
        family,
        profileId: settings?.profileId ?? null,
        selected: settings?.selected ?? "classic",
        pending: waiting && displayedPage !== page,
        shogiSprites: settings?.shogiSprites,
        select: settings?.select ?? ignoreSelection,
        setBoardVisible,
        setSettingsVisible,
      }}
    >
      {children}
      {eligible && Verify && (
        <Verify
          family={family}
          page={page}
          standardShogi={standardShogi}
          saved={saved}
          recheckWhileVisible={boardVisible || settingsVisible}
          publish={publish}
        />
      )}
    </BoardAppearanceSettingsContext.Provider>
  );
}
