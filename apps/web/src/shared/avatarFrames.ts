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
  target: string;
  roomChat: boolean;
  listeners: Set<Subscriber>;
  frame: Frame;
  expiresAt: number;
  dueAt: number;
  roomScope?: string;
  request?: AbortController;
};

const entries = new Map<string, Entry>();
const active = new Map<AbortController, boolean>();
const roomChatBatchIntervalMs = 1_000;
let nextRoomChatBatchAt = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let suspended = false;
let offline = false;
// 戻ったときに始めた照会は、失敗しても確認済みの枠を期限まで残します。
let returningBatch = false;

function canDisplay() {
  return navigator.onLine !== false && !offline && !suspended;
}

function visible() {
  return document.visibilityState !== "hidden" && canDisplay();
}

function publish(entry: Entry, frame: Frame, expiresAt = 0) {
  const changed = entry.frame !== frame;
  entry.frame = frame;
  entry.expiresAt = expiresAt;
  if (changed) for (const listener of entry.listeners) listener();
}

function nextRequestAt(entry: Entry) {
  return entry.roomChat ? Math.max(entry.dueAt, nextRoomChatBatchAt) : entry.dueAt;
}

function schedule() {
  clearTimeout(timer);
  if (!entries.size || !visible()) return;
  let next = Infinity;
  for (const entry of entries.values()) {
    if (!entry.request) next = Math.min(next, nextRequestAt(entry));
    if (entry.frame) next = Math.min(next, entry.expiresAt);
  }
  if (next < Infinity) timer = setTimeout(refresh, Math.max(next - Date.now(), 0));
}

function refresh(returning = false) {
  if (!visible()) return;
  const startedAt = Date.now();
  const regular: Pending[] = [];
  const roomChat: Pending[] = [];
  for (const [key, entry] of entries) {
    if (entry.expiresAt <= startedAt) publish(entry, undefined);
    if (entry.request) {
      if (returning) active.set(entry.request, true);
      continue;
    }
    if (nextRequestAt(entry) > startedAt) continue;
    (entry.roomChat ? roomChat : regular).push([key, entry]);
  }
  // 旧Workerが新しい発言参照を拒んでも、既存の参照は照会できます。
  returningBatch = returning;
  requestFrameBatches(regular, startedAt);
  if (roomChat.length) {
    nextRoomChatBatchAt = startedAt + roomChatBatchIntervalMs;
    requestFrameBatches(roomChat, startedAt);
  }
  schedule();
}

function requestFrameBatches(targets: Pending[], startedAt: number) {
  let batch: Pending[] = [];
  const rooms = new Set<string>();
  for (const pending of targets) {
    const scope = pending[1].roomScope;
    if (
      batch.length === avatarFramesBatchSize ||
      (scope && !rooms.has(scope) && rooms.size === avatarFrameRoomBatchSize)
    ) {
      void requestFrames(batch, startedAt);
      batch = [];
      rooms.clear();
    }
    batch.push(pending);
    if (scope) rooms.add(scope);
  }
  if (batch.length) void requestFrames(batch, startedAt);
}

async function requestFrames(batch: Pending[], startedAt: number) {
  const controller = new AbortController();
  active.set(controller, returningBatch);
  for (const [, entry] of batch) entry.request = controller;
  const complete = (body: unknown) => {
    const rows = Array.isArray(body) && body.length === batch.length ? body : undefined;
    const expiresAt = startedAt + avatarFrameMaxAgeMs;
    batch.forEach(([key, entry], index) => {
      if (entries.get(key) !== entry || entry.request !== controller) return;
      entry.request = undefined;
      entry.dueAt = Math.max(startedAt + avatarFrameRefreshMs, Date.now());
      if (!rows && active.get(controller) && entry.expiresAt > Date.now()) return;
      const frame = visible() && expiresAt > Date.now() && rows?.[index]?.avatarFrame === "gold";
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
      body: `[${batch.map(([, entry]) => entry.target).join(",")}]`,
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

function pause() {
  clearTimeout(timer);
  for (const request of active.keys()) request.abort();
  active.clear();
  for (const entry of entries.values()) entry.request = undefined;
}

function invalidate() {
  pause();
  nextRoomChatBatchAt = 0;
  for (const entry of entries.values()) {
    entry.dueAt = 0;
    publish(entry, undefined);
  }
  schedule();
}

function onReturn() {
  if (visible()) refresh(true);
  else pause();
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
  document.addEventListener("visibilitychange", onReturn);
  window.addEventListener("focus", onReturn);
}

function stopWatchingPage() {
  window.removeEventListener("offline", onConnectivityChange);
  window.removeEventListener("online", onConnectivityChange);
  window.removeEventListener("pagehide", invalidate);
  window.removeEventListener("pageshow", onPageShow);
  window.removeEventListener("avatarframechange", onSettingChange);
  document.removeEventListener("visibilitychange", onReturn);
  window.removeEventListener("focus", onReturn);
  suspended = false;
  offline = false;
  invalidate();
}

function subscribe(
  key: string,
  target: string,
  roomScope: string | undefined,
  roomChat: boolean,
  listener: Subscriber,
) {
  if (!entries.size) watchPage();
  let entry = entries.get(key);
  if (!entry) {
    entry = {
      target,
      roomChat,
      frame: undefined,
      dueAt: 0,
      expiresAt: 0,
      roomScope,
      listeners: new Set(),
    };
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

export function usePublicAvatarFrame(target?: AvatarFrameTarget, revision?: string): Frame {
  const connected = useContext(RoomAvatarFramesConnected);
  const serialized = target && connected ? JSON.stringify(target) : undefined;
  const key = serialized && revision ? `${revision}:${serialized}` : serialized;
  const roomChat = target?.source === "room-chat";
  const roomScope =
    target && "roomId" in target ? `${target.roomId}:${target.instanceId}` : undefined;
  const store = useMemo(
    () => ({
      subscribe: (listener: Subscriber) =>
        key && serialized ? subscribe(key, serialized, roomScope, roomChat, listener) : () => {},
      getSnapshot: () => {
        const entry = key ? entries.get(key) : undefined;
        return entry && entry.expiresAt > Date.now() && canDisplay() ? entry.frame : undefined;
      },
    }),
    [key, roomChat, roomScope, serialized],
  );
  return useSyncExternalStore(store.subscribe, store.getSnapshot, () => undefined);
}
