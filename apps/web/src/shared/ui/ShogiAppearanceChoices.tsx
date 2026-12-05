import { lazy, Suspense, type ComponentType } from "react";
import { Label, RadioGroup } from "@heroui/react";
import {
  shogiAppearanceIds,
  type ShogiAppearanceId,
  shogiAppearances,
} from "@tetraboard/shogi-ui/presentation";
import type { BoardAppearanceChoicesProps } from "./BoardAppearanceSetting";
import { AppRadio } from "./AppRadio";

const ShogiAppearancePreview = lazy<ComponentType<{ id: ShogiAppearanceId }>>(() =>
  import("./ShogiAppearancePreviews").catch(() => ({ default: () => null })),
);

export default function ShogiAppearanceChoices({
  selected,
  onSelect,
}: BoardAppearanceChoicesProps) {
  return (
    <RadioGroup
      orientation="horizontal"
      className="gap-2 border-t border-line pt-3"
      value={selected}
      onChange={onSelect}
    >
      <Label className="text-sm text-ink font-[650]">将棋の盤と駒</Label>
      <div className="grid grid-cols-3 gap-2">
        {shogiAppearanceIds.map((id) => {
          const { face, lines, label } = shogiAppearances[id];
          return (
            <AppRadio key={id} value={id} aria-label={label} className="min-w-0">
              <AppRadio.Content className="w-full flex-col gap-1 rounded-control py-1 text-xs">
                <span
                  aria-hidden="true"
                  className="grid size-9 place-items-center rounded-md border border-solid"
                  style={{ backgroundColor: face, borderColor: lines }}
                >
                  <Suspense fallback={null}>
                    <ShogiAppearancePreview id={id} />
                  </Suspense>
                </span>
                <span className="flex items-center gap-1">
                  <AppRadio.Control>
                    <AppRadio.Indicator />
                  </AppRadio.Control>
                  {label}
                </span>
              </AppRadio.Content>
            </AppRadio>
          );
        })}
      </div>
    </RadioGroup>
  );
}
