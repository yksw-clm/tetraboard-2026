import { shogiAppearanceIds, shogiAppearances } from "@tetraboard/shogi-ui/presentation";
import { boardAppearanceHeadings } from "./boardAppearanceLayout";
import {
  BoardAppearanceRadioGroup,
  type BoardAppearanceSelectionProps,
} from "./BoardAppearanceRadioGroup";
import ShogiAppearancePreview from "./ShogiAppearancePreviews";

export default function ShogiAppearanceChoices(props: BoardAppearanceSelectionProps) {
  return (
    <BoardAppearanceRadioGroup
      {...props}
      heading={boardAppearanceHeadings.shogi}
      ids={shogiAppearanceIds}
      label={(id) => shogiAppearances[id].label}
      preview={(id) => <ShogiAppearancePreview id={id} />}
    />
  );
}
