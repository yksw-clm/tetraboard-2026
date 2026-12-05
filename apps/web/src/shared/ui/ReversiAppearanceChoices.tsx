import { Label, RadioGroup } from "@heroui/react";
import { use } from "react";
import { Stone } from "../../features/room/Stone";
import { loadReversiAppearanceStyles, reversiAppearanceLabels } from "../reversiAppearance";
import { AppRadio } from "./AppRadio";
import type { BoardAppearanceChoicesProps } from "./BoardAppearanceSetting";

export default function ReversiAppearanceChoices({
  selected,
  onSelect,
}: BoardAppearanceChoicesProps) {
  if (!use(loadReversiAppearanceStyles())) return null;
  return (
    <RadioGroup
      orientation="horizontal"
      className="gap-2 border-t border-line pt-3"
      value={selected}
      onChange={onSelect}
    >
      <Label className="text-sm text-ink font-[650]">リバーシの盤と石</Label>
      <div className="grid grid-cols-3 gap-1 min-[360px]:gap-2">
        {Object.entries(reversiAppearanceLabels).map(([id, label]) => (
          <AppRadio key={id} value={id} aria-label={label} className="min-w-0">
            <AppRadio.Content className="relative w-full flex-col gap-1 rounded-control px-0 py-1">
              <AppRadio.Control className="absolute top-1 left-1">
                <AppRadio.Indicator />
              </AppRadio.Control>
              <span
                aria-hidden="true"
                className="reversi-board grid size-9 grid-cols-2 grid-rows-2 overflow-hidden rounded-md border border-solid border-[#175c3d] bg-[#238657]"
                data-reversi-appearance={id}
              >
                {(["white", "black", "red", "blue"] as const).map((color) => (
                  <span
                    key={color}
                    className="reversi-square grid place-items-center border-[#185c407a] odd:border-r nth-[-n+2]:border-b"
                  >
                    <Stone color={color} className="size-3" />
                  </span>
                ))}
              </span>
              <span className="w-full text-center text-[11px] min-[360px]:text-xs">{label}</span>
            </AppRadio.Content>
          </AppRadio>
        ))}
      </div>
    </RadioGroup>
  );
}
