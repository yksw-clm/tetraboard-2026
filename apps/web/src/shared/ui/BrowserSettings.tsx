import { useContext, useEffect, useRef, useState } from "react";
import { useIsSupporter } from "../../features/account/useSupporterAvatarFrame";
import { preloadRecovery } from "../preloadRecovery";
import { BoardAppearanceSettingsContext } from "../boardAppearanceSettingsContext";
import { AppButton } from "./AppButton";
import { AppDialog } from "./AppDialog";
import { AppIcon } from "./AppIcon";
import type { BrowserSettingsDialogContentProps } from "./BrowserSettingsDialogContent";
import type { AppTheme } from "./appTheme";
import {
  getBrowserSettingsDialogContent,
  importBrowserSettingsDialogContent,
} from "./importBrowserSettingsDialogContent";

type SettingsContent = Awaited<ReturnType<typeof importBrowserSettingsDialogContent>>["default"];

function BrowserSettingsContent(props: BrowserSettingsDialogContentProps) {
  const [Content, setContent] = useState<SettingsContent | "failed" | undefined>(
    () => getBrowserSettingsDialogContent()?.default,
  );
  useEffect(() => {
    if (Content) return;
    let active = true;
    void importBrowserSettingsDialogContent().then(
      ({ default: content }) => {
        if (active) setContent(() => content);
      },
      () => {
        if (active) setContent("failed");
      },
    );
    return () => {
      active = false;
    };
  }, [Content]);

  if (Content === "failed")
    return (
      <div className="grid justify-items-start gap-3">
        <p className="m-0" role="alert">
          設定を読み込めませんでした。アプリが更新された可能性があります。
        </p>
        <AppButton size="compact" appearance="secondary" onPress={() => preloadRecovery.reload()}>
          再読み込み
        </AppButton>
      </div>
    );
  return Content ? <Content {...props} /> : <p role="status">設定を読み込んでいます…</p>;
}

export function BrowserSettingsButton({
  theme = "default",
  compact = false,
  isOpen,
  onOpenChange,
  disabled = false,
  appearanceScope = "header",
  appearanceVisit,
  showStampSetting,
}: {
  theme?: AppTheme;
  compact?: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  appearanceScope?: BrowserSettingsDialogContentProps["appearanceScope"];
  appearanceVisit?: BrowserSettingsDialogContentProps["appearanceVisit"];
  showStampSetting?: boolean;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = isOpen ?? localOpen;
  const anchor = useRef<HTMLButtonElement>(null);
  const supporterHint = useIsSupporter();
  const boardSettings = useContext(BoardAppearanceSettingsContext);
  function preload() {
    if (disabled) return;
    void importBrowserSettingsDialogContent().then(
      ({ default: content }) => {
        if (appearanceScope === "header" && supporterHint) content.preloadBoardAppearanceChoices();
        if (
          appearanceScope === "board" &&
          boardSettings &&
          (supporterHint || boardSettings.profileId)
        )
          content.preloadBoardAppearanceChoices(boardSettings.family);
      },
      () => {},
    );
  }
  function setOpen(value: boolean) {
    if (onOpenChange) onOpenChange(value);
    else setLocalOpen(value);
    if (!value) requestAnimationFrame(() => anchor.current?.focus({ preventScroll: true }));
  }
  return (
    <>
      <AppButton
        ref={anchor}
        appearance="quiet"
        size="compact"
        isIconOnly
        isDisabled={disabled}
        aria-label="表示・サウンド設定"
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerEnter={preload}
        onFocus={preload}
        onPointerDown={preload}
        onPress={() => setOpen(true)}
        className={compact ? "size-6 min-h-0! min-w-0! p-0! rounded-md" : "size-11 min-w-11 p-0"}
      >
        <AppIcon name="preferences" />
      </AppButton>
      {open && (
        <AppDialog
          title="表示・サウンド設定"
          theme={theme}
          size="compact"
          onClose={() => setOpen(false)}
        >
          <BrowserSettingsContent
            appearanceScope={appearanceScope}
            appearanceVisit={appearanceVisit}
            showStampSetting={showStampSetting}
          />
        </AppDialog>
      )}
    </>
  );
}
