import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import {
  avatarFramesBatchSize,
  avatarFramesPath,
  avatarFrameMaxAgeMs,
  avatarFrameRefreshMs,
  avatarFrameRoomBatchSize,
  avatarFrameTimeoutMs,
  type AvatarFrameTarget,
  type PlayerProfileTarget,
} from "@tetraboard/protocol";

type Frame = "gold" | undefined;
type Subscriber = () => void;
type Pending = readonly [string, Entry];
type Entry = {
  listeners: Set<Subscriber>;
  frame: Frame;
  expiresAt: number;
  dueAt: number;
  roomScope?: string;
  request?: AbortController;
};

const entries = new Map<string, Entry>();
const active = new Set<AbortController>();
let timer: ReturnType<typeof setTimeout> | undefined;
let suspended = false;
let offline = false;

function visible() {
  return (
    document.visibilityState !== "hidden" && navigator.onLine !== false && !offline && !suspended
  );
}

function publish(entry: Entry, frame: Frame, expiresAt = 0) {
  const changed = entry.frame !== frame;
  entry.frame = frame;
  entry.expiresAt = expiresAt;
  if (changed) for (const listener of entry.listeners) listener();
}

function schedule() {
  clearTimeout(timer);
  if (!entries.size || !visible()) return;
  let next = Infinity;
  for (const entry of entries.values()) {
    if (!entry.request) next = Math.min(next, entry.dueAt);
    if (entry.frame) next = Math.min(next, entry.expiresAt);
  }
  if (next < Infinity) timer = setTimeout(refresh, Math.max(next - Date.now(), 0));
}

function refresh() {
  if (!visible()) return;
  const startedAt = Date.now();
  let batch: Pending[] = [];
  const rooms = new Set<string>();
  for (const [key, entry] of entries) {
    if (entry.expiresAt <= startedAt) publish(entry, undefined);
    if (entry.request || entry.dueAt > startedAt) continue;
    const scope = entry.roomScope;
    if (
      batch.length === avatarFramesBatchSize ||
      (scope && !rooms.has(scope) && rooms.size === avatarFrameRoomBatchSize)
    ) {
      void requestFrames(batch, startedAt);
      batch = [];
      rooms.clear();
    }
    batch.push([key, entry]);
    if (scope) rooms.add(scope);
  }
  if (batch.length) void requestFrames(batch, startedAt);
  schedule();
}

async function requestFrames(batch: Pending[], startedAt: number) {
  const controller = new AbortController();
  active.add(controller);
  for (const [, entry] of batch) entry.request = controller;
  const complete = (body: unknown) => {
    const rows = Array.isArray(body) && body.length === batch.length ? body : [];
    const expiresAt = startedAt + avatarFrameMaxAgeMs;
    batch.forEach(([key, entry], index) => {
      if (entries.get(key) !== entry || entry.request !== controller) return;
      entry.request = undefined;
      entry.dueAt = Math.max(startedAt + avatarFrameRefreshMs, Date.now());
      const frame = visible() && expiresAt > Date.now() && rows[index]?.avatarFrame === "gold";
      publish(entry, frame ? "gold" : undefined, frame ? expiresAt : 0);
    });
    active.delete(controller);
    schedule();
  };
  const timeout = setTimeout(() => {
    controller.abort();
    complete(undefined);
  }, avatarFrameTimeoutMs);
  controller.signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
  try {
    const response = await fetch(`/api${avatarFramesPath}`, {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: `[${batch.map(([key]) => key).join(",")}]`,
      signal: controller.signal,
    });
    const body: unknown = response.ok ? await response.json() : undefined;
    if (!controller.signal.aborted) complete(body);
  } catch {
    if (!controller.signal.aborted) complete(undefined);
  } finally {
    clearTimeout(timeout);
  }
}

function invalidate() {
  for (const request of active) request.abort();
  active.clear();
  for (const entry of entries.values()) {
    entry.request = undefined;
    entry.dueAt = 0;
    publish(entry, undefined);
  }
  schedule();
}

function onPageShow(event: PageTransitionEvent) {
  if (event.persisted) invalidate();
}

function onConnectivityChange(event: Event) {
  offline = event.type === "offline";
  invalidate();
}

function onSettingChange(event: Event) {
  suspended = (event as CustomEvent<boolean>).detail === true;
  invalidate();
}

function watchPage() {
  window.addEventListener("offline", onConnectivityChange);
  window.addEventListener("online", onConnectivityChange);
  window.addEventListener("pagehide", invalidate);
  window.addEventListener("pageshow", onPageShow);
  window.addEventListener("avatarframechange", onSettingChange);
  document.addEventListener("visibilitychange", invalidate);
}

function stopWatchingPage() {
  window.removeEventListener("offline", onConnectivityChange);
  window.removeEventListener("online", onConnectivityChange);
  window.removeEventListener("pagehide", invalidate);
  window.removeEventListener("pageshow", onPageShow);
  window.removeEventListener("avatarframechange", onSettingChange);
  document.removeEventListener("visibilitychange", invalidate);
  suspended = false;
  offline = false;
  invalidate();
}

function subscribe(key: string, roomScope: string | undefined, listener: Subscriber) {
  if (!entries.size) watchPage();
  let entry = entries.get(key);
  if (!entry) {
    entry = { frame: undefined, dueAt: 0, expiresAt: 0, roomScope, listeners: new Set() };
    entries.set(key, entry);
  }
  entry.listeners.add(listener);
  schedule();
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size) return;
    entries.delete(key);
    if (!entries.size) stopWatchingPage();
    else schedule();
  };
}

export function frameTarget(target?: PlayerProfileTarget | null): AvatarFrameTarget | undefined {
  if (!target) return;
  switch (target.source) {
    case "room":
      return {
        source: "room",
        roomId: target.roomId,
        instanceId: target.instanceId,
        playerId: target.playerId,
      };
    case "match":
      return { source: "match", matchId: target.matchId, playerId: target.playerId };
    case "profile":
      return { source: "profile", profileId: target.profileId };
  }
}

export const RoomAvatarFramesConnected = createContext(true);

export function usePublicAvatarFrame(target?: AvatarFrameTarget): Frame {
  const connected = useContext(RoomAvatarFramesConnected);
  const key = target && connected ? JSON.stringify(target) : undefined;
  const roomScope =
    target && "roomId" in target ? `${target.roomId}:${target.instanceId}` : undefined;
  const store = useMemo(
    () => ({
      subscribe: (listener: Subscriber) => (key ? subscribe(key, roomScope, listener) : () => {}),
      getSnapshot: () => {
        const entry = key ? entries.get(key) : undefined;
        return entry && entry.expiresAt > Date.now() && visible() ? entry.frame : undefined;
      },
    }),
    [key, roomScope],
  );
  return useSyncExternalStore(store.subscribe, store.getSnapshot, () => undefined);
}
