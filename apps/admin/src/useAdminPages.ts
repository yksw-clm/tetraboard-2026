import { useEffect, useMemo, useRef, useState } from "react";
import {
  avatarFrameMaxAgeMs,
  avatarFrameRefreshMs,
  avatarFrameTimeoutMs,
} from "@tetraboard/protocol";
import { AdminApiError, adminAccessDeniedEvent } from "./api";
import { adminFramePageStartedAt, readAdminPage } from "./adminAvatarFramePage";
import { useAdminData } from "./useAdminData";

type Page = { nextCursor: string | null };
const withCursor = (url: string, cursor: string) =>
  `${url}${url.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(cursor)}`;

async function reloadPages<T extends Page>(
  url: string,
  parse: (body: unknown) => T,
  count: number,
  signal: AbortSignal,
) {
  const pages: T[] = [];
  let next = url;
  const seen = new Set<string>();
  while (pages.length < count) {
    const page = await readAdminPage(next, parse, signal, true);
    pages.push(page);
    if (!page.nextCursor) break;
    if (seen.has(page.nextCursor)) throw new Error("ページを更新できませんでした。");
    seen.add(page.nextCursor);
    next = withCursor(url, page.nextCursor);
  }
  return pages;
}

export function useAdminPages<T extends Page>(
  url: string,
  parse: (body: unknown) => T,
  avatarFrames = false,
) {
  const initial = useAdminData(url, parse, avatarFrames);
  const first = initial.data;
  const [snapshot, setSnapshot] = useState<{ first: T | null; pages: T[]; frames: boolean }>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ message: string; status?: number } | null>(null);
  const request = useRef<AbortController | null>(null);
  const background = useRef<AbortController | null>(null);
  const denied = [401, 403].includes(failure?.status ?? initial.status ?? 0);
  const basePages = useMemo(() => (first && !denied ? [first] : []), [first, denied]);
  const current = !denied && snapshot?.first === first ? snapshot : undefined;
  const pages = current?.pages ?? basePages;
  const cursor = pages.at(-1)?.nextCursor;
  useEffect(() => () => request.current?.abort(), [url]);

  useEffect(() => {
    if (!avatarFrames || !first || denied || initial.loading) return;
    let renewal: ReturnType<typeof setTimeout> | undefined;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const visible = () => document.visibilityState !== "hidden" && navigator.onLine !== false;
    function cancel() {
      background.current?.abort();
      background.current = null;
      clearTimeout(timeout);
      clearTimeout(expiry);
      clearTimeout(renewal);
    }
    function clear() {
      setSnapshot({ first, pages, frames: false });
    }
    function poll() {
      if (!visible()) return;
      if (request.current) {
        renewal = setTimeout(poll, 5000);
        return;
      }
      const controller = new AbortController();
      background.current = controller;
      const retry = () => {
        clear();
        renewal = setTimeout(poll, avatarFrameRefreshMs);
      };
      timeout = setTimeout(() => {
        controller.abort();
        background.current = null;
        retry();
      }, avatarFrameTimeoutMs);
      controller.signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
      void reloadPages(url, parse, pages.length, controller.signal)
        .then((fresh) => {
          if (!controller.signal.aborted) setSnapshot({ first, pages: fresh, frames: true });
        })
        .catch(() => {
          if (!controller.signal.aborted) retry();
        })
        .finally(() => {
          if (background.current !== controller) return;
          background.current = null;
          clearTimeout(timeout);
        });
    }
    function resume() {
      suspend();
      poll();
    }
    function suspend() {
      cancel();
      request.current?.abort();
      request.current = null;
      setBusy(false);
      clear();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) resume();
    }
    if (visible()) {
      const at = Math.min(...pages.map(adminFramePageStartedAt));
      renewal = setTimeout(poll, Math.max(at + avatarFrameRefreshMs - Date.now(), 0));
      expiry = setTimeout(clear, Math.max(at + avatarFrameMaxAgeMs - Date.now(), 0));
    }
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    window.addEventListener("offline", suspend);
    window.addEventListener("pageshow", restore);
    window.addEventListener(adminAccessDeniedEvent, suspend);
    return () => {
      cancel();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", suspend);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener(adminAccessDeniedEvent, suspend);
    };
  }, [avatarFrames, busy, denied, first, initial.loading, pages, parse, url]);

  async function more() {
    if (!cursor || request.current || denied) return;
    background.current?.abort();
    setBusy(true);
    setFailure(null);
    const controller = new AbortController();
    request.current = controller;
    try {
      const page = await readAdminPage(
        withCursor(url, cursor),
        parse,
        controller.signal,
        avatarFrames,
      );
      if (!controller.signal.aborted)
        setSnapshot({ first, pages: [...pages, page], frames: current?.frames !== false });
    } catch (cause) {
      if (!controller.signal.aborted) {
        const status = cause instanceof AdminApiError ? cause.status : undefined;
        setFailure({
          message: cause instanceof Error ? cause.message : "追加取得できませんでした。",
          status,
        });
        setSnapshot({ first, pages, frames: false });
        if (status === 401 || status === 403) initial.discard();
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  function refresh() {
    if (denied) return;
    request.current?.abort();
    request.current = null;
    background.current?.abort();
    setBusy(false);
    setSnapshot(undefined);
    setFailure(null);
    initial.refresh();
  }
  return {
    pages,
    showFrames(page: T) {
      return (
        avatarFrames &&
        current?.frames !== false &&
        typeof document !== "undefined" &&
        document.visibilityState !== "hidden" &&
        navigator.onLine !== false &&
        Date.now() < adminFramePageStartedAt(page) + avatarFrameMaxAgeMs
      );
    },
    denied,
    loading: initial.loading,
    loadingMore: busy,
    error: failure?.message ?? initial.error,
    status: failure?.status ?? initial.status,
    cursor,
    more,
    refresh,
  };
}
