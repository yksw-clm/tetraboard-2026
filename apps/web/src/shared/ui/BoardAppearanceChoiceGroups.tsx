import { useEffect, type ReactNode, type RefObject } from "react";
import type { BoardAppearanceFamily } from "../boardAppearance";
import { prepareSavedAppearance } from "../boardAppearanceAssets";
import { boardAppearanceSettings, useSavedBoardAppearance } from "../boardAppearanceSettings";
import type { VerifiedBoardAppearance } from "../useBoardAppearanceSettings";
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
  children: (visible: boolean) => ReactNode;
};

const choices = {
  shogi: ShogiAppearanceChoices,
  reversi: ReversiAppearanceChoices,
  gomoku: GomokuAppearanceChoices,
};
const families = Object.keys(choices) as BoardAppearanceFamily[];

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
  children,
}: BoardAppearanceChoiceGroupsProps) {
  return (
    <>
      <div className="mt-3 grid gap-3 empty:hidden">
        {(family ? [family] : families).map((id) => (
          <FamilyChoices key={id} family={id} settings={settings} />
        ))}
      </div>
      {children(true)}
    </>
  );
}
