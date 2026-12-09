import { useEffect, type RefObject } from "react";
import type { BoardAppearanceFamily } from "../boardAppearance";
import { prepareSavedAppearance } from "../boardAppearanceAssets";
import { boardAppearanceSettings, useSavedBoardAppearance } from "../boardAppearanceSettings";
import type { VerifiedBoardAppearance } from "../useBoardAppearanceSettings";
import { BoardAppearanceLoadingGroup } from "./BoardAppearanceChoiceLayout";
import { boardAppearanceFamilies, boardAppearanceGroupsClass } from "./boardAppearanceLayout";
import GomokuAppearanceChoices from "./GomokuAppearanceChoices";
import ReversiAppearanceChoices from "./ReversiAppearanceChoices";
import ShogiAppearanceChoices from "./ShogiAppearanceChoices";

type Settings = Pick<VerifiedBoardAppearance, "profileId" | "select"> & {
  assetScope?: object | null;
  canPrepare?: () => boolean;
  appearanceVisit?: RefObject<object | null>;
  standardShogi?: boolean;
};

export type BoardAppearanceChoiceGroupsProps = {
  family?: BoardAppearanceFamily;
  settings: Settings;
  reversiStyles: boolean | null | undefined;
  reserve: boolean;
};

const choices = {
  shogi: ShogiAppearanceChoices,
  reversi: ReversiAppearanceChoices,
  gomoku: GomokuAppearanceChoices,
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
  const Choices = choices[family];
  return <Choices selected={selected} onSelect={(value) => settings.select(family, value)} />;
}

export default function BoardAppearanceChoiceGroups({
  family,
  settings,
  reversiStyles,
  reserve,
}: BoardAppearanceChoiceGroupsProps) {
  return (
    <div className={boardAppearanceGroupsClass}>
      {(family ? [family] : boardAppearanceFamilies).map((id) => {
        if (id === "reversi" && !reversiStyles) {
          return reserve && reversiStyles === undefined ? (
            <BoardAppearanceLoadingGroup key={id} family={id} />
          ) : null;
        }
        return <FamilyChoices key={id} family={id} settings={settings} />;
      })}
    </div>
  );
}
