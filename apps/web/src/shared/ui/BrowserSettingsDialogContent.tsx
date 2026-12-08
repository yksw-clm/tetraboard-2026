import { browserSettings } from "../browserSettings";
import { useBrowserSettings } from "../useBrowserSettings";
import { roomSounds } from "../soundEffects";
import type { BoardAppearanceFamily } from "../boardAppearance";
import BoardAppearanceSetting, { type BoardAppearanceSettingProps } from "./BoardAppearanceSetting";
import {
  BrowserSettingSwitch,
  SettingsStorageNotice,
  StampVisibilitySetting,
} from "./BrowserSettingsControls";
import { preloadBoardAppearanceChoices } from "./boardAppearanceChoices";

export type BrowserSettingsDialogContentProps = {
  appearanceScope: BoardAppearanceSettingProps["scope"] | "none";
  appearanceVisit?: BoardAppearanceSettingProps["appearanceVisit"];
  showStampSetting?: boolean;
};

export default function BrowserSettingsDialogContent({
  appearanceScope,
  appearanceVisit,
  showStampSetting = true,
}: BrowserSettingsDialogContentProps) {
  const { soundEnabled, boardAnimationsEnabled } = useBrowserSettings();
  function renderStorageScope(appearanceVisible: boolean) {
    return (
      <p className="mt-4 text-xs leading-relaxed text-muted">
        {appearanceVisible
          ? `効果音・${showStampSetting ? "スタンプ表示・" : ""}着手アニメーションは、このブラウザで共通の設定です。盤の外観は、このブラウザにアカウントごとに保存します。`
          : "このブラウザで共通の設定です。"}
      </p>
    );
  }
  return (
    <>
      <div className="divide-y divide-line">
        <BrowserSettingSwitch
          label="効果音"
          selected={soundEnabled}
          onChange={(soundEnabled) => {
            browserSettings.update({ soundEnabled });
            if (soundEnabled) roomSounds.activate();
          }}
        />
        {showStampSetting && <StampVisibilitySetting />}
        <BrowserSettingSwitch
          label="着手アニメーション"
          selected={boardAnimationsEnabled}
          onChange={(boardAnimationsEnabled) => browserSettings.update({ boardAnimationsEnabled })}
        />
      </div>
      {appearanceScope !== "none" ? (
        <BoardAppearanceSetting scope={appearanceScope} appearanceVisit={appearanceVisit}>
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

export type BoardAppearancePreload = {
  family: BoardAppearanceFamily;
  profileId: string | null;
} | null;

/** 設定ボタンの先読みで、資格の手がかりか確認済みの資格があるときだけ選択欄を読み込みます。 */
export function preloadBoardAppearance(
  scope: BrowserSettingsDialogContentProps["appearanceScope"],
  supporterHint: boolean,
  board: BoardAppearancePreload | undefined,
) {
  if (
    scope === "header"
      ? supporterHint
      : scope === "board" && board && (supporterHint || board.profileId)
  )
    preloadBoardAppearanceChoices(board?.family);
}
