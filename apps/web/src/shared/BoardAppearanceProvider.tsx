import { useContext, useState, type ReactNode } from "react";
import type { GameId } from "@tetraboard/protocol/games";
import { AccountContext } from "../features/account/useAccount";
import type { BoardAppearanceFamily } from "./boardAppearance";
import { boardAppearanceFamily } from "./boardAppearanceFamily";
import { BoardAppearanceSettingsContext } from "./useBoardAppearanceSettings";
import { useSavedBoardAppearance, useVerifiedBoardAppearance } from "./useVerifiedBoardAppearance";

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
  const [boardVisible, setBoardVisible] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const settings = useVerifiedBoardAppearance({
    page,
    recheckWhileVisible: boardVisible || settingsVisible,
  });
  const selected = useSavedBoardAppearance(settings.profileId, family);
  return (
    <BoardAppearanceSettingsContext.Provider
      value={{ ...settings, family, selected, setBoardVisible, setSettingsVisible }}
    >
      {children}
    </BoardAppearanceSettingsContext.Provider>
  );
}
