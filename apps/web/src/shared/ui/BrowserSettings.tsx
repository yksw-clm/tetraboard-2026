import { lazy, Suspense, useRef, useState, type ComponentType } from "react";
import { AppButton } from "./AppButton";
import { AppDialog } from "./AppDialog";
import { AppIcon } from "./AppIcon";
import type { BrowserSettingsDialogContentProps } from "./BrowserSettingsDialogContent";
import type { AppTheme } from "./appTheme";

const BrowserSettingsDialogContent = lazy<ComponentType<BrowserSettingsDialogContentProps>>(() =>
  import("./BrowserSettingsDialogContent").catch(() => ({
    default: () => (
      <p role="status" className="text-sm text-muted">
        設定を読み込めませんでした。ページを再読み込みしてください。
      </p>
    ),
  })),
);

export function BrowserSettingsButton({
  theme = "default",
  compact = false,
  isOpen,
  onOpenChange,
  disabled = false,
  appearanceScope = "header",
}: {
  theme?: AppTheme;
  compact?: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  appearanceScope?: BrowserSettingsDialogContentProps["appearanceScope"];
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = isOpen ?? localOpen;
  const anchor = useRef<HTMLButtonElement>(null);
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
          <Suspense
            fallback={
              <p role="status" className="text-sm text-muted">
                設定を読み込んでいます…
              </p>
            }
          >
            <BrowserSettingsDialogContent appearanceScope={appearanceScope} />
          </Suspense>
        </AppDialog>
      )}
    </>
  );
}
