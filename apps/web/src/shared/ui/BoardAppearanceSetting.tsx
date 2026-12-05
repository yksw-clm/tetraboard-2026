import { Suspense, useContext, useEffect, type ReactNode, type RefObject } from "react";
import { useLocation } from "react-router";
import { gameCatalog } from "@tetraboard/protocol/games";
import { AccountContext } from "../../features/account/useAccount";
import type { BoardAppearanceFamily } from "../boardAppearance";
import { prepareSavedAppearance } from "../boardAppearanceAssets";
import { boardAppearanceSettings, useSavedBoardAppearance } from "../boardAppearanceSettings";
import { useVerifiedBoardAppearance } from "../useVerifiedBoardAppearance";
import {
  BoardAppearanceSettingsContext,
  loadBoardAppearanceVerification,
  useBoardAppearanceVisibility,
} from "../useBoardAppearanceSettings";
import { boardAppearanceChoices } from "./boardAppearanceChoices";

export type { BoardAppearanceChoicesProps } from "./boardAppearanceChoices";

type Settings = Pick<ReturnType<typeof useVerifiedBoardAppearance>, "profileId" | "select"> & {
  assetScope?: object | null;
  canPrepare?: () => boolean;
  appearanceVisit?: RefObject<object | null>;
  standardShogi?: boolean;
};
export type BoardAppearanceSettingProps = {
  scope: "header" | "board";
  appearanceVisit?: RefObject<object | null>;
  children: (visible: boolean) => ReactNode;
};

function FamilyChoices({
  family,
  settings,
}: {
  family: BoardAppearanceFamily;
  settings: Settings;
}) {
  const selected = useSavedBoardAppearance(settings.profileId, family);
  const { assetScope, canPrepare, appearanceVisit, profileId, standardShogi } = settings;
  useEffect(() => {
    if (!assetScope || !canPrepare || !appearanceVisit) return;
    const visit = appearanceVisit.current;
    if (!visit) return;
    prepareSavedAppearance(
      assetScope,
      family,
      selected,
      standardShogi,
      () =>
        appearanceVisit.current === visit &&
        canPrepare() &&
        boardAppearanceSettings.getSnapshot(profileId, family) === selected,
    );
  }, [assetScope, canPrepare, appearanceVisit, family, profileId, selected, standardShogi]);
  const Choices = boardAppearanceChoices[family];
  return <Choices selected={selected} onSelect={(value) => settings.select(family, value)} />;
}

function VisibleChoices({
  family,
  settings,
  children,
}: {
  family?: BoardAppearanceFamily;
  settings: Settings;
  children: (visible: boolean) => ReactNode;
}) {
  const available = settings.profileId !== null;
  useBoardAppearanceVisibility("settings", available);
  if (!available) return children(false);
  if (family) {
    return (
      <Suspense fallback={children(false)}>
        <div className="mt-3 grid gap-3">
          <FamilyChoices family={family} settings={settings} />
        </div>
        {children(true)}
      </Suspense>
    );
  }
  return (
    <>
      <div className="mt-3 grid gap-3 empty:hidden">
        {(Object.keys(boardAppearanceChoices) as BoardAppearanceFamily[]).map((family) => (
          <Suspense key={family} fallback={null}>
            <FamilyChoices family={family} settings={settings} />
          </Suspense>
        ))}
      </div>
      {children(true)}
    </>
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
