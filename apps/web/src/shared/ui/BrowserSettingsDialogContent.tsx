import { Label, Switch } from "@heroui/react";
import { browserSettings } from "../browserSettings";
import { useBrowserSettings } from "../useBrowserSettings";
import { roomSounds } from "../soundEffects";
import BoardAppearanceSetting, { type BoardAppearanceSettingProps } from "./BoardAppearanceSetting";
import { SettingsStorageNotice, StampVisibilitySetting } from "./BrowserSettingsControls";

export type BrowserSettingsDialogContentProps = {
  appearanceScope: BoardAppearanceSettingProps["scope"] | "none";
};

function renderStorageScope(appearanceVisible: boolean) {
  return (
    <p className="mt-4 text-xs leading-relaxed text-muted">
      {appearanceVisible
        ? "効果音・スタンプ表示・着手アニメーションは、このブラウザで共通の設定です。盤の外観は、このブラウザにアカウントごとに保存します。"
        : "このブラウザで共通の設定です。"}
    </p>
  );
}

export default function BrowserSettingsDialogContent({
  appearanceScope,
}: BrowserSettingsDialogContentProps) {
  const { soundEnabled, boardAnimationsEnabled } = useBrowserSettings();
  return (
    <>
      <div className="divide-y divide-line">
        <Switch
          aria-label="効果音"
          isSelected={soundEnabled}
          onChange={(soundEnabled) => {
            browserSettings.update({ soundEnabled });
            if (soundEnabled) roomSounds.activate();
          }}
          className="w-full [--switch-control-bg-checked:var(--color-brand)] [--switch-control-bg-checked-hover:var(--color-brand-hover)]"
        >
          <Switch.Content className="w-full min-h-12 justify-between gap-3 rounded-control text-sm">
            <Label className="text-ink font-[650]">効果音</Label>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Content>
        </Switch>
        <StampVisibilitySetting />
        <Switch
          aria-label="着手アニメーション"
          isSelected={boardAnimationsEnabled}
          onChange={(boardAnimationsEnabled) => browserSettings.update({ boardAnimationsEnabled })}
          className="w-full [--switch-control-bg-checked:var(--color-brand)] [--switch-control-bg-checked-hover:var(--color-brand-hover)]"
        >
          <Switch.Content className="w-full min-h-12 justify-between gap-3 rounded-control text-sm">
            <Label className="text-ink font-[650]">着手アニメーション</Label>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Content>
        </Switch>
      </div>
      {appearanceScope !== "none" ? (
        <BoardAppearanceSetting scope={appearanceScope}>
          {renderStorageScope}
        </BoardAppearanceSetting>
      ) : (
        renderStorageScope(false)
      )}
      <p className="mt-2 text-xs leading-relaxed text-muted">
        音が出ない場合は、画面を操作し、端末の音量・消音設定を確認してください。
      </p>
      <SettingsStorageNotice />
    </>
  );
}
