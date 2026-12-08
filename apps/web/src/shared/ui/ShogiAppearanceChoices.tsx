import { shogiAppearanceIds, shogiAppearances } from "@tetraboard/shogi-ui/presentation";
import {
  BoardAppearanceRadioGroup,
  type BoardAppearanceSelectionProps,
} from "./BoardAppearanceRadioGroup";
import ShogiAppearancePreview from "./ShogiAppearancePreviews";

export default function ShogiAppearanceChoices(props: BoardAppearanceSelectionProps) {
  return (
    <BoardAppearanceRadioGroup
      {...props}
      heading="将棋の盤と駒"
      ids={shogiAppearanceIds}
      label={(id) => shogiAppearances[id].label}
      preview={(id) => <ShogiAppearancePreview id={id} />}
    />
  );
}
