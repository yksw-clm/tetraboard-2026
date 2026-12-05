import { Label, RadioGroup } from "@heroui/react";
import { useId } from "react";
import { gomokuAppearanceIds, isGomokuAppearanceId } from "../gomokuAppearance";
import { gomokuPalettes, type GomokuAppearance } from "../gomokuPalettes";
import { AppRadio } from "./AppRadio";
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
      className="size-12 rounded-md"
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

export function GomokuAppearanceChoices({
  selected,
  onSelect,
}: {
  selected: string;
  onSelect: (value: string) => void;
}) {
  return (
    <RadioGroup
      orientation="horizontal"
      className="flex-col gap-2 border-t border-line pt-3"
      value={isGomokuAppearanceId(selected) ? selected : "classic"}
      onChange={(value) => {
        if (isGomokuAppearanceId(value)) onSelect(value);
      }}
    >
      <Label className="text-sm text-ink font-[650]">五目並べの盤と石</Label>
      <div className="grid grid-cols-3 gap-2">
        {gomokuAppearanceIds.map((id) => {
          const palette = gomokuPalettes[id];
          return (
            <AppRadio key={id} value={id} aria-label={palette.label} className="min-w-0">
              <AppRadio.Content className="w-full flex-col gap-1 rounded-control py-1 text-xs">
                <GomokuAppearancePreview palette={palette} />
                <span className="flex items-center gap-1">
                  <AppRadio.Control>
                    <AppRadio.Indicator />
                  </AppRadio.Control>
                  {palette.label}
                </span>
              </AppRadio.Content>
            </AppRadio>
          );
        })}
      </div>
    </RadioGroup>
  );
}

export default GomokuAppearanceChoices;
