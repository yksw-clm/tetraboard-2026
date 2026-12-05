import { useEffect, useState } from "react";
import {
  avatarFrameMaxAgeMs,
  avatarFrameRefreshMs,
  avatarFrameTimeoutMs,
} from "@tetraboard/protocol";
import { adminAccessDeniedEvent, adminRequest } from "./api";

const pageTimes = new WeakMap<object, number>();
const visible = () => document.visibilityState !== "hidden" && navigator.onLine !== false;
export const adminFramePageStartedAt = (page: object) => pageTimes.get(page) ?? 0;

export async function readAdminPage<T>(
  url: string,
  parse: (body: unknown) => T,
  signal: AbortSignal,
  avatarFrames: boolean,
) {
  const at = Date.now();
  const response = await adminRequest(url, signal, avatarFrames);
  const page = parse(response);
  if (avatarFrames && page && typeof page === "object") pageTimes.set(page, at);
  return page;
}

export function useAdminAvatarFramePage<T extends object>(
  url: string,
  base: T | null,
  parse: (body: unknown) => T,
) {
  const [snapshot, setSnapshot] = useState<{ url: string; base: T; page: T; fresh: boolean }>();
  useEffect(() => {
    if (!base) return;
    const source = base;
    let controller: AbortController | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let renewal: ReturnType<typeof setTimeout> | undefined;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    function stop() {
      controller?.abort();
      clearTimeout(timeout);
      clearTimeout(renewal);
      clearTimeout(expiry);
    }
    function clear() {
      setSnapshot((current) => ({
        url,
        base: source,
        page: current?.url === url && current.base === source ? current.page : source,
        fresh: false,
      }));
    }
    function schedule(at: number) {
      renewal = setTimeout(read, Math.max(at + avatarFrameRefreshMs - Date.now(), 0));
      expiry = setTimeout(clear, Math.max(at + avatarFrameMaxAgeMs - Date.now(), 0));
    }
    function read() {
      controller?.abort();
      clearTimeout(timeout);
      clearTimeout(renewal);
      if (!visible()) return;
      const request = new AbortController();
      controller = request;
      timeout = setTimeout(() => {
        request.abort();
        clear();
        renewal = setTimeout(read, avatarFrameRefreshMs);
      }, avatarFrameTimeoutMs);
      void readAdminPage(url, parse, request.signal, true)
        .then((page) => {
          if (request.signal.aborted) return;
          clearTimeout(expiry);
          setSnapshot({ url, base: source, page, fresh: true });
          schedule(pageTimes.get(page)!);
        })
        .catch(() => {
          if (request.signal.aborted) return;
          clear();
          renewal = setTimeout(read, avatarFrameRefreshMs);
        })
        .finally(() => {
          if (controller === request && !request.signal.aborted) clearTimeout(timeout);
        });
    }
    function resume() {
      stop();
      clear();
      read();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) resume();
    }
    function denied() {
      stop();
      clear();
    }
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    window.addEventListener("offline", denied);
    window.addEventListener("pageshow", restore);
    window.addEventListener(adminAccessDeniedEvent, denied);
    if (visible()) schedule(pageTimes.get(source) ?? 0);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", denied);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener(adminAccessDeniedEvent, denied);
    };
  }, [url, base, parse]);
  const current = snapshot?.base === base && snapshot?.url === url ? snapshot : undefined;
  const page = current?.page ?? base;
  return {
    page,
    showFrames:
      page !== null &&
      current?.fresh !== false &&
      typeof document !== "undefined" &&
      visible() &&
      Date.now() < (pageTimes.get(page) ?? 0) + avatarFrameMaxAgeMs,
  };
}
