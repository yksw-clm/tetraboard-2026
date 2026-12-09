import { Label, RadioGroup } from "@heroui/react";
import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
import { useState } from "react";
import { AppButton } from "../../shared/ui/AppButton";
import { AppDialog } from "../../shared/ui/AppDialog";
import { AppRadio } from "../../shared/ui/AppRadio";
import { gameThemes } from "../../shared/ui/appTheme";
import {
  readPracticeOptions,
  savePracticeOptions,
  type PracticeOptions,
} from "../practice/practicePreferences";
import { RoomModeSetting } from "./RoomModeSetting";

export function PracticeLevelDialog({
  game,
  onStart,
  onClose,
}: {
  game: GameId;
  onStart: (options: PracticeOptions) => void;
  onClose: () => void;
}) {
  const [options, setOptions] = useState(() => readPracticeOptions(game));
  const { hasModes } = gameCatalog[game];
  return (
    <AppDialog title="CPUと遊ぶ" compactHeader theme={gameThemes[game]} onClose={onClose}>
      <div className="flex flex-col gap-1 text-[13px] leading-[1.8] text-muted">
        <p>CPUと対局します。</p>
        <p>この対局は記録されません。</p>
      </div>
      <form
        className="mt-[22px] flex flex-col gap-[22px]"
        onSubmit={(event) => {
          event.preventDefault();
          savePracticeOptions(game, options);
          onStart(options);
        }}
      >
        {hasModes && (
          <RoomModeSetting
            practice
            mode={options.mode}
            onChange={(mode) => setOptions((previous) => ({ ...previous, mode }))}
          />
        )}
        <RadioGroup
          className="min-w-0 m-0 p-0 border-0 flex-col! gap-[10px]! [&>.label]:text-[13px] [&>.label]:font-[650] [&>.label]:mb-0 [&>.label]:p-0"
          name="cpu-level"
          value={String(options.level)}
          onChange={(value) => {
            if (value === "1" || value === "2")
              setOptions((previous) => ({ ...previous, level: value === "1" ? 1 : 2 }));
          }}
          orientation="horizontal"
        >
          <Label>CPUレベル</Label>
          <div className="grid grid-cols-2 gap-[10px] [@media(max-width:400px)]:grid-cols-1 [&_.radio]:min-w-0">
            {([1, 2] as const).map((level) => (
              <AppRadio
                key={level}
                value={String(level)}
                autoFocus={!hasModes && options.level === level}
              >
                <AppRadio.Content className="flex items-center gap-[9px] py-[13px] px-3 border border-solid border-line rounded-[11px] cursor-pointer font-normal w-full data-[selected=true]:border-entry-selection-line data-[selected=true]:bg-entry-selection-surface">
                  <AppRadio.Control>
                    <AppRadio.Indicator />
                  </AppRadio.Control>
                  <span className="text-[13px] font-[650]">
                    Lv{level}（{level === 1 ? "よわい" : "ふつう"}）
                  </span>
                </AppRadio.Content>
              </AppRadio>
            ))}
          </div>
        </RadioGroup>
        <div className="flex gap-3 [&>*]:flex-1">
          <AppButton slot="close" appearance="secondary" className="min-h-12">
            キャンセル
          </AppButton>
          <AppButton type="submit" className="min-h-12">
            対局を始める
          </AppButton>
        </div>
      </form>
    </AppDialog>
  );
}
