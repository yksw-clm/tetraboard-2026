import {
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { useLocation } from "react-router";
import { gameCatalog } from "@tetraboard/protocol/games";
import { AccountContext } from "../../features/account/useAccount";
import { useIsSupporter } from "../../features/account/useSupporterAvatarFrame";
import { membershipRequestTimeoutMs } from "../../features/supporter/supporterMembershipRecheck";
import { useVerifiedBoardAppearance } from "../useVerifiedBoardAppearance";
import { BoardAppearanceSettingsContext } from "../boardAppearanceSettingsContext";
import {
  loadBoardAppearanceVerification,
  useBoardAppearanceVisibility,
} from "../useBoardAppearanceSettings";
import { BoardAppearanceLoadingGroup } from "./BoardAppearanceChoiceLayout";
import { boardAppearanceFamilies, boardAppearanceGroupsClass } from "./boardAppearanceLayout";
import {
  boardAppearanceChoices,
  preloadBoardAppearanceChoices,
  reversiPreviewStyles,
} from "./boardAppearanceChoices";
import type { BoardAppearanceChoiceGroupsProps } from "./BoardAppearanceChoiceGroups";

export type BoardAppearanceSettingProps = {
  scope: "header" | "board";
  appearanceVisit?: RefObject<object | null>;
  children: (visible: boolean) => ReactNode;
};

function LoadingGroups({ family }: Pick<BoardAppearanceChoiceGroupsProps, "family">) {
  return (
    <div
      className={boardAppearanceGroupsClass}
      role="status"
      aria-label="盤の外観を読み込んでいます"
    >
      {(family ? [family] : boardAppearanceFamilies).map((id) => (
        <BoardAppearanceLoadingGroup key={id} family={id} />
      ))}
    </div>
  );
}

function PendingMembership({
  family,
  children,
}: Pick<BoardAppearanceChoiceGroupsProps, "family"> &
  Pick<BoardAppearanceSettingProps, "children">) {
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const timeout = setTimeout(() => setTimedOut(true), membershipRequestTimeoutMs);
    return () => clearTimeout(timeout);
  }, []);
  return (
    <>
      {!timedOut && <LoadingGroups family={family} />}
      {children(!timedOut)}
    </>
  );
}

function VisibleChoices({
  family,
  settings,
  checking,
  children,
}: Pick<BoardAppearanceChoiceGroupsProps, "family" | "settings"> &
  Pick<BoardAppearanceSettingProps, "children"> & { checking: boolean }) {
  const available = settings.profileId !== null;
  const hint = useIsSupporter();
  const load = available || (checking && hint);
  const { subscribe, getSnapshot } = boardAppearanceChoices.groups;
  const choices = useSyncExternalStore(subscribe, getSnapshot);
  const reversiStyles = useSyncExternalStore(
    reversiPreviewStyles.subscribe,
    reversiPreviewStyles.getSnapshot,
  );
  useEffect(() => {
    if (load) preloadBoardAppearanceChoices(family);
  }, [family, load]);
  useBoardAppearanceVisibility("settings", available);
  if (!available) {
    return hint && checking ? (
      <PendingMembership family={family}>{children}</PendingMembership>
    ) : (
      children(false)
    );
  }
  const Groups = choices?.default;
  const reserve = hint && choices === undefined;
  return (
    <>
      {Groups && (
        <Groups family={family} settings={settings} reversiStyles={reversiStyles} reserve={hint} />
      )}
      {reserve && <LoadingGroups family={family} />}
      {children(
        reserve ||
          (Boolean(Groups) &&
            (family !== "reversi" ||
              Boolean(reversiStyles) ||
              (hint && reversiStyles === undefined))),
      )}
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
    <VisibleChoices
      settings={{ ...settings, appearanceVisit, standardShogi }}
      checking={settings.pending}
    >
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
      <VisibleChoices family={settings.family} settings={settings} checking={settings.checking}>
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
