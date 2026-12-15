import { notificationRequest, NotificationRequestError } from "./notificationRequest.ts";
import { notificationUnreadSchema, type Notification } from "@tetraboard/protocol";
import { createFetchStore, pollFetch, watchFetchOnReturn } from "../client/fetchStore.ts";
import { NotificationCache } from "./notificationCache.ts";
import {
  anonymousReadsKey,
  isAnonymousRead,
  loadAnonymousReads,
  saveAnonymousReads,
} from "./anonymousReads.ts";

const refreshInterval = 30_000;
const unreadPath = "account/notifications/unread";

type NotificationStatus = {
  hasUnread: boolean;
  upperBound: number;
  storageError: boolean;
};

class NotificationRequestScope {
  controller = new AbortController();
  private requests = new Map<string, Promise<unknown>>();

  share(path: string, load: () => Promise<unknown>) {
    const active = this.requests.get(path);
    if (active) return active;
    const pending = load().finally(() => {
      if (this.requests.get(path) === pending) this.requests.delete(path);
    });
    this.requests.set(path, pending);
    return pending;
  }
  forget(path: string) {
    this.requests.delete(path);
  }
}

export function createNotificationCenter(
  key: string,
  anonymousOwner: boolean,
  preload?: () => Promise<unknown>,
  onUnauthorized?: () => void,
) {
  const store = createFetchStore<NotificationStatus>(key);
  const cache = new NotificationCache(key);
  const scope = new NotificationRequestScope();
  const anonymous: { current: ReturnType<typeof loadAnonymousReads>["state"] } = { current: null };
  const valid = () => !scope.controller.signal.aborted;
  const request = async (path: string, body?: unknown, signal?: AbortSignal) => {
    if (!valid()) throw new Error("本人を確認しています。");
    const ownerSignal = scope.controller.signal;
    const load = () =>
      notificationRequest(
        path,
        signal ? AbortSignal.any([ownerSignal, signal]) : ownerSignal,
        body,
        onUnauthorized,
      );
    const value = await (body === undefined && !signal ? scope.share(path, load) : load());
    if (!valid()) throw new Error("本人が切り替わりました。");
    return value;
  };
  const requestList = async (path: string) => {
    // 一覧を取得できた時点で、ベルからすぐ表示できるようにします。
    const [value, responses] = await Promise.all([
      request(path),
      import("./notificationResponses.ts"),
      preload?.(),
    ]);
    return responses.parseNotificationList(value);
  };
  const storeAnonymous = (state: NonNullable<typeof anonymous.current>) => {
    if (!valid()) return;
    anonymous.current = state;
    const saved = saveAnonymousReads(state);
    store.update((data) => ({ ...data, storageError: !saved }));
  };
  const list = async (cursor?: string) => {
    const revision = cache.getRevision();
    let page = await requestList(
      `notifications${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    if (!valid() || revision !== cache.getRevision())
      throw new Error("お知らせが更新されました。再試行してください。");
    if (anonymousOwner) {
      anonymous.current = loadAnonymousReads().state;
      if (!anonymous.current) storeAnonymous({ through: page.upperBound, ids: [] });
      page = {
        ...page,
        notifications: page.notifications.map((n) => ({
          ...n,
          read: isAnonymousRead(anonymous.current!, n.id, n.legacy),
        })),
      };
    }
    return cursor === undefined ? cache.store(page) : cache.apply(page);
  };
  const loadStatus = async (signal: AbortSignal): Promise<NotificationStatus> => {
    if (anonymousOwner) {
      const first = await list();
      const state = anonymous.current!;
      let page = first;
      let hasUnread = false;
      for (;;) {
        signal.throwIfAborted();
        if (page.notifications.some((n) => !isAnonymousRead(state, n.id, n.legacy))) {
          hasUnread = true;
          break;
        }
        if (
          !page.nextCursor ||
          !page.notifications.length ||
          page.notifications.at(-1)!.id <= state.through
        )
          break;
        page = await requestList(
          `notifications?after=${state.through}&cursor=${encodeURIComponent(page.nextCursor)}`,
        );
      }
      return {
        hasUnread,
        upperBound: first.upperBound,
        storageError: loadAnonymousReads().storageError,
      };
    }
    // 初回は未読確認と一覧を並行取得し、ロビーやベル操作を待たせません。
    const unreadRequest = request(unreadPath, undefined, signal);
    if (!cache.getSnapshot()) void list().catch(() => {});
    const result = notificationUnreadSchema.parse(await unreadRequest);
    signal.throwIfAborted();
    const page = cache.getSnapshot();
    if (page && page.upperBound !== result.upperBound) void list().catch(() => {});
    return {
      hasUnread:
        result.hasUnread ||
        Boolean(page?.notifications.some((n) => n.id > result.upperBound && !n.read)),
      upperBound: result.upperBound,
      storageError: false,
    };
  };
  const refresh = () => (valid() ? store.load(loadStatus) : Promise.resolve());
  function watch() {
    const wake = () => {
      if (document.visibilityState !== "hidden") return store.load(loadStatus, refreshInterval);
    };
    const refreshVisible = () => {
      if (document.visibilityState !== "hidden") void refresh();
    };
    const onStorage = (event: StorageEvent) => {
      if (!anonymousOwner || (event.key && event.key !== anonymousReadsKey)) return;
      store.invalidate();
      refreshVisible();
    };
    void wake();
    const unwatch = watchFetchOnReturn(wake);
    const stopPolling = pollFetch(wake, () => store.remaining(refreshInterval), refreshInterval);
    window.addEventListener("online", refreshVisible);
    window.addEventListener("storage", onStorage);
    return () => {
      unwatch();
      stopPolling();
      window.removeEventListener("online", refreshVisible);
      window.removeEventListener("storage", onStorage);
    };
  }
  const read = async (n: Notification) => {
    if (!valid()) throw new Error("本人を確認しています。");
    if (anonymousOwner) {
      if (!anonymous.current) await list();
      const state = anonymous.current!;
      if (!isAnonymousRead(state, n.id, n.legacy))
        storeAnonymous({ ...state, ids: [...state.ids, n.id] });
    } else {
      try {
        await request("account/notifications/read", { id: n.id });
      } catch (error) {
        if (valid() && error instanceof NotificationRequestError && error.status === 404) {
          cache.remove(n.id);
          scope.forget("notifications");
        }
        throw error;
      }
    }
    if (!valid()) throw new Error("本人が切り替わりました。");
    cache.markRead(n.id);
    store.cancel();
    void refresh();
  };
  const readAll = async (through: number) => {
    if (!valid()) throw new Error("本人を確認しています。");
    if (anonymousOwner)
      storeAnonymous({
        through: Math.max(through, anonymous.current?.through ?? 0),
        ids: (anonymous.current?.ids ?? []).filter((id) => id > through),
      });
    else await request("account/notifications/read-all", { through });
    if (!valid()) throw new Error("本人が切り替わりました。");
    cache.markThrough(through);
    store.cancel();
    store.update((data) => ({
      ...data,
      hasUnread: data.upperBound > through && data.hasUnread,
    }));
    void refresh();
  };
  const readAnnouncement = async (id: string) => {
    const cached = cache
      .getSnapshot()
      ?.notifications.find((n) => n.kind === "announcement" && n.announcement.id === id);
    if (cached) {
      await read(cached);
      return;
    }
    const page = await requestList(`notifications?announcementId=${encodeURIComponent(id)}`);
    if (page.notifications[0]) await read(page.notifications[0]);
  };

  return {
    store,
    cache,
    watch,
    refresh,
    list,
    read,
    readAll,
    readAnnouncement,
    dispose() {
      scope.controller.abort();
      store.cancel();
    },
  };
}
export type NotificationCenter = ReturnType<typeof createNotificationCenter>;
