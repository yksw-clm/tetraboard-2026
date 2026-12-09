import { useCallback, useEffect, useRef, useState } from "react";

const refreshMs = 50_000;
const maxAgeMs = 60_000;
const requestTimeoutMs = 10_000;
const visible = () => document.visibilityState !== "hidden" && navigator.onLine !== false;

type BadgeRead<T> = { value: T; badgeLifetimeMs?: number };
type Snapshot<T> = {
  value: T;
  scope: string;
  expires: number;
  badgeExpires: number;
  wallOffset: number;
};

function snapshotTime(snapshot: Snapshot<unknown>) {
  return Math.max(performance.now(), Date.now() + snapshot.wallOffset);
}

export function useFreshSupporterBadge<T>(
  scope: string | null,
  read: (signal: AbortSignal) => Promise<BadgeRead<T>>,
) {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>();
  const action = useRef<() => void>(null);
  const refresh = useCallback(() => action.current?.(), []);

  useEffect(() => {
    if (!scope) return;
    const key = scope;
    let controller: AbortController | undefined;
    let renewal: ReturnType<typeof setTimeout>;
    let expiry: ReturnType<typeof setTimeout>;
    let badgeExpiry: ReturnType<typeof setTimeout>;
    let timeout: ReturnType<typeof setTimeout>;
    let returning = false;

    function stop() {
      controller?.abort();
      controller = undefined;
      clearTimeout(renewal);
      clearTimeout(timeout);
    }
    function clear() {
      clearTimeout(expiry);
      clearTimeout(badgeExpiry);
      setSnapshot(undefined);
    }
    function pause() {
      stop();
      clear();
    }
    function reset() {
      pause();
      if (visible()) void check();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) reset();
    }
    function onReturn() {
      if (!visible()) return stop();
      setSnapshot((previous) => {
        if (!previous) return previous;
        const now = snapshotTime(previous);
        if (previous.expires <= now) return undefined;
        return previous.badgeExpires && previous.badgeExpires <= now
          ? { ...previous, badgeExpires: 0 }
          : previous;
      });
      if (!controller) void check();
      returning = true;
    }
    async function check() {
      stop();
      if (!visible()) return clear();
      returning = false;
      const began = Date.now();
      const monotonicStart = performance.now();
      const age = () => Math.max(Date.now() - began, performance.now() - monotonicStart);
      const request = new AbortController();
      controller = request;
      const current = () => controller === request && !request.signal.aborted && visible();
      timeout = setTimeout(() => {
        if (!current()) return;
        stop();
        if (!returning) clear();
        renewal = setTimeout(check, Math.max(0, refreshMs - age()));
      }, requestTimeoutMs);
      try {
        const result = await read(request.signal);
        if (!current()) return;
        const remaining = maxAgeMs - age();
        if (remaining <= 0) return clear();
        clearTimeout(expiry);
        clearTimeout(badgeExpiry);
        const badgeRemaining = (result.badgeLifetimeMs ?? Infinity) - age();
        const received = performance.now();
        const next = {
          value: result.value,
          scope: key,
          expires: received + remaining,
          badgeExpires: received + badgeRemaining,
          wallOffset: received - Date.now(),
        };
        expiry = setTimeout(clear, remaining);
        if (badgeRemaining > 0 && badgeRemaining < remaining) {
          badgeExpiry = setTimeout(() => {
            setSnapshot((confirmed) =>
              confirmed === next ? { ...next, badgeExpires: 0 } : confirmed,
            );
          }, badgeRemaining);
        }
        setSnapshot(next);
      } catch {
        if (current() && !returning) clear();
      } finally {
        if (current()) {
          controller = undefined;
          clearTimeout(timeout);
          renewal = setTimeout(check, Math.max(0, refreshMs - age()));
        }
      }
    }

    action.current = reset;
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("pagehide", pause);
    window.addEventListener("pageshow", restore);
    window.addEventListener("focus", onReturn);
    window.addEventListener("online", reset);
    window.addEventListener("offline", reset);
    reset();
    return () => {
      pause();
      action.current = null;
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("pagehide", pause);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("online", reset);
      window.removeEventListener("offline", reset);
    };
  }, [read, scope]);

  const now = snapshot ? snapshotTime(snapshot) : 0;
  const fresh =
    snapshot?.scope === scope && navigator.onLine !== false && snapshot.expires > now
      ? snapshot
      : undefined;
  return { value: fresh?.value, badgeFresh: Boolean(fresh && fresh.badgeExpires > now), refresh };
}
