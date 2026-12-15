import type { Snippet } from "svelte";
import type { BadgeNotification } from "@tetraboard/protocol";
import type { AppTheme } from "../appTheme.ts";
export type ToastContent = {
  title: string | Snippet;
  description: string | Snippet | { award: BadgeNotification; onShown: () => void };
  accountIdentity?: string;
  polite?: boolean;
  centered?: boolean;
  theme?: AppTheme;
};
type Entry = {
  key: string;
  content: ToastContent;
  remaining: number;
  started: number;
  timer?: ReturnType<typeof setTimeout>;
  exiting: boolean;
  onClose?: () => void;
};
export class ToastQueue {
  private sequence = 0;
  private entries: Entry[] = [];
  private listeners = new Set<() => void>();
  private pauses = new Set<string>();
  get visibleToasts() {
    return this.entries;
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private publish() {
    for (const listener of this.listeners) listener();
  }
  private start(item: Entry) {
    if (this.pauses.size || item.exiting || item.remaining === 0) return;
    item.started = Date.now();
    item.timer = setTimeout(() => this.close(item.key), item.remaining);
  }
  pause(reason: string, paused: boolean) {
    if (this.pauses.has(reason) === paused) return;
    if (paused) {
      if (!this.pauses.size)
        for (const item of this.entries) {
          if (!item.timer || item.exiting) continue;
          clearTimeout(item.timer);
          item.remaining = Math.max(1, item.remaining - (Date.now() - item.started));
        }
      this.pauses.add(reason);
    } else {
      this.pauses.delete(reason);
      if (!this.pauses.size) for (const item of this.entries) this.start(item);
    }
  }
  add(content: ToastContent, options: { timeout?: number; onClose?: () => void } = {}) {
    const item: Entry = {
      key: String(++this.sequence),
      content,
      remaining: options.timeout ?? 4000,
      started: 0,
      exiting: false,
      onClose: options.onClose,
    };
    this.entries = [item, ...this.entries];
    this.start(item);
    this.publish();
    return item.key;
  }
  close(key: string) {
    const item = this.entries.find((entry) => entry.key === key);
    if (!item || item.exiting) return;
    item.exiting = true;
    clearTimeout(item.timer);
    item.timer = setTimeout(() => {
      this.entries = this.entries.filter((entry) => entry !== item);
      this.publish();
    }, 300);
    item.onClose?.();
    this.publish();
  }
  clear() {
    for (const item of this.entries) this.close(item.key);
  }
}
