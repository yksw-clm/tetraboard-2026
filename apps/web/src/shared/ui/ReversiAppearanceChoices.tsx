import { use } from "react";
import { Stone } from "../../features/room/Stone";
import { loadReversiAppearanceStyles, reversiAppearanceLabels } from "../reversiAppearance";
import {
  BoardAppearanceRadioGroup,
  type BoardAppearanceSelectionProps,
} from "./BoardAppearanceRadioGroup";

const reversiAppearanceIds = Object.keys(
  reversiAppearanceLabels,
) as (keyof typeof reversiAppearanceLabels)[];

export default function ReversiAppearanceChoices(props: BoardAppearanceSelectionProps) {
  if (!use(loadReversiAppearanceStyles())) return null;
  return (
    <BoardAppearanceRadioGroup
      {...props}
      heading="リバーシの盤と石"
      ids={reversiAppearanceIds}
      label={(id) => reversiAppearanceLabels[id]}
      preview={(id) => (
        <span
          className="reversi-board grid size-full grid-cols-2 grid-rows-2 rounded-[inherit] border border-solid border-[#175c3d] bg-[#238657]"
          data-reversi-appearance={id}
        >
          {(["white", "black", "red", "blue"] as const).map((color) => (
            <span
              key={color}
              className="reversi-square grid place-items-center border-[#185c407a] odd:border-r nth-[-n+2]:border-b"
            >
              <Stone color={color} className="size-4" />
            </span>
          ))}
        </span>
      )}
    />
  );
}
