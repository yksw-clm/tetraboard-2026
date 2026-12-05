import { Label, Switch } from "@heroui/react";
import { browserSettings } from "../browserSettings";
import { useBrowserSettings } from "../useBrowserSettings";

export function SettingsStorageNotice() {
  const { storageError } = useBrowserSettings();
  return storageError ? (
    <p role="status" className="mt-2 text-xs text-muted">
      この画面では反映されていますが、次回の読み込み後は保持されない場合があります。
    </p>
  ) : null;
}

export function StampVisibilitySetting({ compact = false }: { compact?: boolean }) {
  const { stampsVisible } = useBrowserSettings();
  return (
    <Switch
      aria-label="カード上のスタンプ表示"
      isSelected={stampsVisible}
      onChange={(stampsVisible) => browserSettings.update({ stampsVisible })}
      className="w-full [--switch-control-bg-checked:var(--color-brand)] [--switch-control-bg-checked-hover:var(--color-brand-hover)]"
    >
      <Switch.Content
        className={`w-full justify-between gap-3 rounded-control ${compact ? "min-h-10 px-2 text-xs" : "min-h-12 text-sm"}`}
      >
        <Label className="text-ink font-[650]">カード上のスタンプ表示</Label>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
      </Switch.Content>
    </Switch>
  );
}
