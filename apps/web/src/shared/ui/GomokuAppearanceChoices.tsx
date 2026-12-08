import { useId } from "react";
import { gomokuAppearanceIds, isGomokuAppearanceId } from "../gomokuAppearance";
import { gomokuPalettes, type GomokuAppearance } from "../gomokuPalettes";
import { boardAppearanceHeadings } from "./boardAppearanceLayout";
import {
  BoardAppearanceRadioGroup,
  type BoardAppearanceSelectionProps,
} from "./BoardAppearanceRadioGroup";
import { GomokuBoardSvg, GomokuStone, gomokuGridStart } from "./GomokuBoardSvg";

const previewStones = [
  { color: "black", x: 6, y: 6 },
  { color: "white", x: 8, y: 6 },
  { color: "red", x: 6, y: 8 },
  { color: "blue", x: 8, y: 8 },
] as const;

function GomokuAppearancePreview({ palette }: { palette: GomokuAppearance }) {
  const idPrefix = useId();
  return (
    <GomokuBoardSvg
      palette={palette}
      idPrefix={idPrefix}
      className="size-full"
      viewBox="5.6 5.6 5 5"
    >
      {previewStones.map(({ color, x, y }) => (
        <GomokuStone
          key={color}
          palette={palette}
          idPrefix={idPrefix}
          color={color}
          cx={x + gomokuGridStart}
          cy={y + gomokuGridStart}
        />
      ))}
    </GomokuBoardSvg>
  );
}

export default function GomokuAppearanceChoices({
  selected,
  onSelect,
}: BoardAppearanceSelectionProps) {
  return (
    <BoardAppearanceRadioGroup
      heading={boardAppearanceHeadings.gomoku}
      ids={gomokuAppearanceIds}
      label={(id) => gomokuPalettes[id].label}
      preview={(id) => <GomokuAppearancePreview palette={gomokuPalettes[id]} />}
      selected={isGomokuAppearanceId(selected) ? selected : "classic"}
      onSelect={(value) => {
        if (isGomokuAppearanceId(value)) onSelect(value);
      }}
    />
  );
}
