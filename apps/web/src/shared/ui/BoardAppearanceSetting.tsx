import { Suspense, useContext, useEffect, type ReactNode, type RefObject } from "react";
import { useLocation } from "react-router";
import { gameCatalog } from "@tetraboard/protocol/games";
import { AccountContext } from "../../features/account/useAccount";
import { useVerifiedBoardAppearance } from "../useVerifiedBoardAppearance";
import {
  BoardAppearanceSettingsContext,
  loadBoardAppearanceVerification,
  useBoardAppearanceVisibility,
} from "../useBoardAppearanceSettings";
import { boardAppearanceChoices } from "./boardAppearanceChoices";
import type { BoardAppearanceChoiceGroupsProps } from "./BoardAppearanceChoiceGroups";

export type BoardAppearanceSettingProps = {
  scope: "header" | "board";
  appearanceVisit?: RefObject<object | null>;
  children: (visible: boolean) => ReactNode;
};

function VisibleChoices({ family, settings, children }: BoardAppearanceChoiceGroupsProps) {
  const available = settings.profileId !== null;
  useBoardAppearanceVisibility("settings", available);
  if (!available) return children(false);
  return (
    <Suspense fallback={children(false)}>
      <boardAppearanceChoices.Content family={family} settings={settings}>
        {children}
      </boardAppearanceChoices.Content>
    </Suspense>
  );
}

function HeaderAppearanceSetting({
  children,
  appearanceVisit,
}: Pick<BoardAppearanceSettingProps, "children" | "appearanceVisit">) {
  const settings = useVerifiedBoardAppearance({ recheckWhileVisible: true });
  const { assetScope } = settings;
  const pathname = useLocation().pathname.replace(/\/$/, "");
  const standardShogi =
    pathname === gameCatalog.shogi.lobbyPath
      ? true
      : pathname === gameCatalog["four-shogi"].lobbyPath
        ? false
        : undefined;
  useEffect(() => {
    if (assetScope) void loadBoardAppearanceVerification(assetScope).catch(() => {});
  }, [assetScope]);
  return (
    <VisibleChoices settings={{ ...settings, appearanceVisit, standardShogi }}>
      {children}
    </VisibleChoices>
  );
}

export default function BoardAppearanceSetting({
  scope,
  children,
  appearanceVisit,
}: BoardAppearanceSettingProps) {
  const settings = useContext(BoardAppearanceSettingsContext);
  const account = useContext(AccountContext);
  if (scope === "board") {
    return settings ? (
      <VisibleChoices family={settings.family} settings={settings}>
        {children}
      </VisibleChoices>
    ) : (
      children(false)
    );
  }
  return account ? (
    <HeaderAppearanceSetting appearanceVisit={appearanceVisit}>{children}</HeaderAppearanceSetting>
  ) : (
    children(false)
  );
}
