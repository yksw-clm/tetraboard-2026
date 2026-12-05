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

export function BrowserSettingSwitch({
  label,
  selected,
  onChange,
  compact = false,
}: {
  label: string;
  selected: boolean;
  onChange: (selected: boolean) => void;
  compact?: boolean;
}) {
  return (
    <label
      data-selected={selected}
      className={`switch switch__content w-full flex-row items-center justify-between gap-3 rounded-control [--switch-control-bg-checked:var(--color-brand)] [--switch-control-bg-checked-hover:var(--color-brand-hover)] ${compact ? "min-h-10 px-2 text-xs" : "min-h-12 text-sm"}`}
    >
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        className="peer sr-only"
        checked={selected}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      <span className="text-ink font-[650]">{label}</span>
      <span aria-hidden="true" className="switch__control peer-focus-visible:status-focused">
        <span className="switch__thumb" />
      </span>
    </label>
  );
}

export function StampVisibilitySetting({ compact = false }: { compact?: boolean }) {
  const { stampsVisible } = useBrowserSettings();
  return (
    <BrowserSettingSwitch
      label="カード上のスタンプ表示"
      selected={stampsVisible}
      onChange={(stampsVisible) => browserSettings.update({ stampsVisible })}
      compact={compact}
    />
  );
}
