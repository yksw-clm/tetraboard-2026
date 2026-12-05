import { isShogiAppearanceId, type ShogiAppearanceId } from "@tetraboard/shogi-ui/presentation";

const appearanceSettingsPrefix = "tetraboard:appearance:v1:";

export function appearanceSettingsKey(profileId: string): string {
  return appearanceSettingsPrefix + profileId;
}

function parseAppearanceSettings(raw: string | null): Record<string, unknown> {
  try {
    const value: unknown = raw === null ? null : JSON.parse(raw);
    if (value && typeof value === "object" && !Array.isArray(value))
      return value as Record<string, unknown>;
  } catch {
    // 壊れた保存値は初期値で扱います。
  }
  return {};
}

export class ShogiAppearanceSettingsStore {
  private selections = new Map<string, ShogiAppearanceId>();
  private unsaved = new Set<string>();
  private listeners = new Set<() => void>();

  private readonly storage: () => Pick<Storage, "getItem" | "setItem">;

  constructor(storage: () => Pick<Storage, "getItem" | "setItem">) {
    this.storage = storage;
  }

  getSnapshot(profileId: string | null): ShogiAppearanceId {
    if (!profileId) return "classic";
    const key = appearanceSettingsKey(profileId);
    if (!this.selections.has(key)) {
      try {
        this.syncEntry(key, this.storage().getItem(key));
      } catch {
        this.selections.set(key, "classic");
      }
    }
    return this.selections.get(key) ?? "classic";
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  update(profileId: string | null, selected: ShogiAppearanceId): void {
    if (!profileId) return;
    const key = appearanceSettingsKey(profileId);
    try {
      const storage = this.storage();
      const fields = parseAppearanceSettings(storage.getItem(key));
      storage.setItem(key, JSON.stringify({ ...fields, shogi: selected }));
      this.unsaved.delete(key);
    } catch {
      this.unsaved.add(key);
    }
    this.selections.set(key, selected);
    this.notify();
  }

  sync(key: string | null, raw: string | null): void {
    if (key !== null && !this.selections.has(key)) return;
    if (key === null) {
      for (const storedKey of this.selections.keys()) this.syncEntry(storedKey, null);
    } else this.syncEntry(key, raw);
    this.notify();
  }

  private syncEntry(key: string, raw: string | null): void {
    if (this.unsaved.has(key)) return;
    const { shogi } = parseAppearanceSettings(raw);
    this.selections.set(key, isShogiAppearanceId(shogi) ? shogi : "classic");
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

export const shogiAppearanceSettings = new ShogiAppearanceSettingsStore(() => localStorage);
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    try {
      if (event.storageArea !== null && event.storageArea !== localStorage) return;
      shogiAppearanceSettings.sync(event.key, event.newValue);
    } catch {
      // 保存領域にアクセスできない間は表示中の選択を保ちます。
    }
  });
}
