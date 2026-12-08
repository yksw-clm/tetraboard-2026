import { notificationRequest, NotificationRequestError } from "./notificationRequest";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { notificationUnreadSchema, type Notification } from "@tetraboard/protocol";
import { createFetchStore, pollFetch, watchFetchOnReturn } from "../../shared/fetchStore";
import { useAccount } from "../account/useAccount";
import { NotificationContext } from "./NotificationContext";
import { NotificationCache } from "./notificationCache";
import { preloadNotificationDialog } from "./notificationDialogLoader";
import {
  anonymousReadsKey,
  isAnonymousRead,
  loadAnonymousReads,
  saveAnonymousReads,
} from "./anonymousReads";

const refreshInterval = 30_000;
const unreadPath = "account/notifications/unread";

type NotificationStatus = {
  hasUnread: boolean;
  upperBound: number;
  storageError: boolean;
};

class NotificationRequestScope {
  readonly identity: string | null;
  controller = new AbortController();
  private users = 0;
  private requests = new Map<string, Promise<unknown>>();
  constructor(identity: string | null) {
    this.identity = identity;
  }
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
  attach() {
    this.users++;
    return () => {
      this.users--;
      queueMicrotask(() => {
        if (!this.users) this.controller.abort();
      });
    };
  }
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const account = useAccount();
  const anonymousOwner = !account.user;
  const key = JSON.stringify([
    account.user ? (account.user.profileId ?? account.user.username ?? "") : null,
    account.readSessionRef,
  ]);
  const store = useMemo(() => createFetchStore<NotificationStatus>(key), [key]);
  const identity = account.loading || account.error ? null : store.key;
  const [headers, setHeaders] = useState(0);
  const status = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const cache = useMemo(() => new NotificationCache(key), [key]);
  const cachedPage = useSyncExternalStore(cache.subscribe, cache.getSnapshot, cache.getSnapshot);
  const scope = useMemo(() => new NotificationRequestScope(identity), [identity]);
  const current = useRef<NotificationRequestScope | null>(null);
  useLayoutEffect(() => {
    if (!scope.identity && current.current) store.invalidate();
    current.current = scope.identity ? scope : null;
  }, [scope, store]);
  const anonymous = useRef<ReturnType<typeof loadAnonymousReads>["state"]>(null);
  const registerHeader = useCallback(() => {
    setHeaders((n) => n + 1);
    return () => setHeaders((n) => n - 1);
  }, []);
  const valid = useCallback(
    () => current.current === scope && !scope.controller.signal.aborted,
    [scope],
  );
  const request = useCallback(
    async (path: string, body?: unknown, signal?: AbortSignal) => {
      if (!valid()) throw new Error("本人を確認しています。");
      const ownerSignal = scope.controller.signal;
      const load = () =>
        notificationRequest(
          path,
          signal ? AbortSignal.any([ownerSignal, signal]) : ownerSignal,
          body,
        );
      const value = await (body === undefined && !signal ? scope.share(path, load) : load());
      if (!valid()) throw new Error("本人が切り替わりました。");
      return value;
    },
    [valid, scope],
  );
  const requestList = useCallback(
    async (path: string) => {
      // 一覧を取得できた時点で、ベルからすぐ表示できるようにします。
      const [value, responses] = await Promise.all([
        request(path),
        import("./notificationResponses"),
        preloadNotificationDialog(),
      ]);
      return responses.parseNotificationList(value);
    },
    [request],
  );
  const storeAnonymous = useCallback(
    (state: NonNullable<typeof anonymous.current>) => {
      if (!valid()) return;
      anonymous.current = state;
      const saved = saveAnonymousReads(state);
      store.update((data) => ({ ...data, storageError: !saved }));
    },
    [store, valid],
  );
  const list = useCallback(
    async (cursor?: string) => {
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
    },
    [anonymousOwner, requestList, storeAnonymous, valid, cache],
  );
  const loadStatus = useCallback(
    async (signal: AbortSignal): Promise<NotificationStatus> => {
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
    },
    [anonymousOwner, request, requestList, list, cache],
  );
  const refresh = useCallback(
    () => (valid() ? store.load(loadStatus) : Promise.resolve()),
    [valid, store, loadStatus],
  );
  useEffect(() => {
    if (!headers || !identity) return;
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
  }, [headers, identity, anonymousOwner, loadStatus, refresh, store]);
  useEffect(() => scope.attach(), [scope]);
  const read = useCallback(
    async (n: Notification) => {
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
    },
    [anonymousOwner, list, refresh, request, storeAnonymous, valid, cache, scope, store],
  );
  const readAll = useCallback(
    async (through: number) => {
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
    },
    [anonymousOwner, refresh, request, storeAnonymous, valid, cache, store],
  );
  const readAnnouncement = useCallback(
    async (id: string) => {
      const cached = cache
        .getSnapshot()
        ?.notifications.find((n) => n.kind === "announcement" && n.announcement.id === id);
      if (cached) {
        await read(cached);
        return;
      }
      const page = await requestList(`notifications?announcementId=${encodeURIComponent(id)}`);
      if (page.notifications[0]) await read(page.notifications[0]);
    },
    [requestList, read, cache],
  );
  const hasUnread = Boolean(identity && status.data?.hasUnread);
  const error =
    identity && status.error && !status.data ? "お知らせを更新できませんでした。" : null;
  const storageError = Boolean(identity && status.data?.storageError);
  const value = useMemo(
    () => ({
      identity,
      hasUnread,
      error,
      storageError,
      cachedPage: identity ? cachedPage : null,
      subscribeLatest: cache.subscribeLatest,
      registerHeader,
      refresh,
      list,
      read,
      readAll,
      readAnnouncement,
    }),
    [
      identity,
      hasUnread,
      error,
      storageError,
      cachedPage,
      cache,
      registerHeader,
      refresh,
      list,
      read,
      readAll,
      readAnnouncement,
    ],
  );
  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}
