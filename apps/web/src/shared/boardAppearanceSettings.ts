import { useSyncExternalStore } from "react";
import { isBoardAppearanceId, type BoardAppearanceFamily } from "./boardAppearance";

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

type AppearanceEntry = {
  saved: Record<string, unknown>;
  unsaved: Partial<Record<BoardAppearanceFamily, string>>;
};

export class BoardAppearanceSettingsStore {
  private entries = new Map<string, AppearanceEntry>();
  private listeners = new Set<() => void>();

  private readonly storage: () => Pick<Storage, "getItem" | "setItem">;

  constructor(storage: () => Pick<Storage, "getItem" | "setItem">) {
    this.storage = storage;
  }

  getSnapshot(profileId: string | null, family: BoardAppearanceFamily | undefined): string {
    if (!profileId || !family) return "classic";
    const { saved, unsaved } = this.entry(appearanceSettingsKey(profileId));
    const selected = unsaved[family] ?? saved[family];
    return isBoardAppearanceId(family, selected) ? selected : "classic";
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  update(profileId: string | null, family: BoardAppearanceFamily, selected: string): void {
    if (!profileId || !isBoardAppearanceId(family, selected)) return;
    const key = appearanceSettingsKey(profileId);
    const entry = this.entries.get(key) ?? { saved: {}, unsaved: {} };
    this.entries.set(key, entry);
    try {
      const storage = this.storage();
      const fields = parseAppearanceSettings(storage.getItem(key));
      entry.saved = fields;
      const updated = { ...fields, [family]: selected };
      storage.setItem(key, JSON.stringify(updated));
      entry.saved = updated;
      delete entry.unsaved[family];
    } catch {
      entry.unsaved[family] = selected;
    }
    this.notify();
  }

  sync(key: string | null, raw: string | null): void {
    if (key === null) {
      for (const entry of this.entries.values()) entry.saved = {};
    } else {
      const entry = this.entries.get(key);
      if (!entry) return;
      entry.saved = parseAppearanceSettings(raw);
    }
    this.notify();
  }

  private entry(key: string): AppearanceEntry {
    const existing = this.entries.get(key);
    if (existing) return existing;
    const entry = { saved: {}, unsaved: {} };
    try {
      entry.saved = parseAppearanceSettings(this.storage().getItem(key));
    } catch {
      // 読み取れない間は標準を表示します。
    }
    this.entries.set(key, entry);
    return entry;
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

export const boardAppearanceSettings = new BoardAppearanceSettingsStore(() => localStorage);

const classic = () => "classic";

export function useSavedBoardAppearance(profileId: string | null, family: BoardAppearanceFamily) {
  return useSyncExternalStore(
    boardAppearanceSettings.subscribe,
    () => boardAppearanceSettings.getSnapshot(profileId, family),
    classic,
  );
}
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    try {
      if (event.storageArea !== null && event.storageArea !== localStorage) return;
      boardAppearanceSettings.sync(event.key, event.newValue);
    } catch {
      // 保存領域にアクセスできない間は表示中の選択を保ちます。
    }
  });
}
