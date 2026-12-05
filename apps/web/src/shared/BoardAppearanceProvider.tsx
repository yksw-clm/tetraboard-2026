import { useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { GameId } from "@tetraboard/protocol/games";
import { AccountContext, useAccount } from "../features/account/useAccount";
import {
  accountRequestGeneration,
  isCurrentAccountRequest,
} from "../features/account/accountRequestScope";
import type { BoardAppearanceFamily } from "./boardAppearance";
import { boardAppearanceFamily } from "./boardAppearanceFamily";
import {
  BoardAppearanceSettingsContext,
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
    <AccountBoardAppearance family={family} page={page}>
      {children}
    </AccountBoardAppearance>
  ) : (
    children
  );
}

function AccountBoardAppearance({
  family,
  page,
  children,
}: {
  family: BoardAppearanceFamily;
  page: string;
  children: ReactNode;
}) {
  const {
    user,
    generation = accountRequestGeneration(),
    identityGeneration,
    sessionViewerRef,
    loading,
    error,
    isConfirmedSession,
  } = useAccount();
  const confirmed = Boolean(
    user && !user.isGuest && !loading && !error && isConfirmedSession?.(user) === true,
  );
  const scope = useMemo(
    () => ({ family, page, user, generation, identityGeneration, sessionViewerRef, confirmed }),
    [family, page, user, generation, identityGeneration, sessionViewerRef, confirmed],
  );
  const [boardVisible, setBoardVisible] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [verification, setVerification] =
    useState<Awaited<ReturnType<typeof loadBoardAppearanceVerification>>>();
  const [snapshot, setSnapshot] = useState<{
    scope: typeof scope;
    settings: VerifiedBoardAppearance;
  }>();
  useEffect(() => {
    if (!confirmed) return;
    let current = true;
    void loadBoardAppearanceVerification().then(
      (module) => {
        if (current) setVerification(module);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [confirmed]);

  const publish = useCallback(
    (settings: VerifiedBoardAppearance | undefined) =>
      setSnapshot(settings ? { scope, settings } : undefined),
    [scope],
  );
  const settings =
    snapshot?.scope === scope &&
    isCurrentAccountRequest(generation) &&
    // eslint-disable-next-line react/purity -- 照会タイマーが遅れても期限切れの表示を防ぎます。
    snapshot.settings.expires > Date.now()
      ? snapshot.settings
      : null;
  const Verify = verification?.default;
  return (
    <BoardAppearanceSettingsContext.Provider
      value={{
        family,
        profileId: settings?.profileId ?? null,
        selected: settings?.selected ?? "classic",
        select: settings?.select ?? ignoreSelection,
        setBoardVisible,
        setSettingsVisible,
      }}
    >
      {children}
      {confirmed && Verify && (
        <Verify
          family={family}
          page={page}
          recheckWhileVisible={boardVisible || settingsVisible}
          publish={publish}
        />
      )}
    </BoardAppearanceSettingsContext.Provider>
  );
}
