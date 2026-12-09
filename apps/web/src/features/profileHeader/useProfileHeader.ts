import {
  profileHeaderImageLimit,
  profileHeaderMetadataUrl,
  publicProfileHeaderSchema,
} from "@tetraboard/protocol/profile-header";
import { useCallback, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAccount, type SessionFocusRecheck, type SupporterSession } from "../account/useAccount";
import {
  elapsed,
  forgetDisplayedHeader,
  hasDisplayedHeader,
  keepCachedHeader,
  markDisplayedHeader,
  profileHeaderMaxAgeMs,
  readCachedHeader,
  takeCachedHeader,
  type HeaderImage,
} from "./profileHeaderCache";

const refreshMs = 45_000;
const requestTimeoutMs = 15_000;

const visible = () => document.visibilityState !== "hidden" && navigator.onLine !== false;

export function useProfileHeaderSession() {
  const {
    user,
    loading,
    revalidating,
    focusCheckFailed,
    error,
    sessionViewerRef,
    supporterSession,
    isConfirmedSession,
    sessionFocusRecheck,
    boardHistory,
  } = useAccount();
  const [scope, setScope] = useState<{
    session?: SupporterSession;
    completed?: SessionFocusRecheck;
    revision: number;
  }>({ revision: 0 });
  const [expired, setExpired] = useState<SessionFocusRecheck>();
  const [restored, setRestored] = useState<typeof boardHistory>();
  const historyPending = Boolean(
    boardHistory && (boardHistory.hidden || (loading && restored !== boardHistory)),
  );
  if (boardHistory && !boardHistory.hidden && !loading && restored !== boardHistory)
    setRestored(boardHistory);
  const verified =
    !loading &&
    !revalidating &&
    !focusCheckFailed &&
    !error &&
    !historyPending &&
    supporterSession?.profileId === user?.profileId &&
    supporterSession?.viewerRef === sessionViewerRef &&
    isConfirmedSession?.(user)
      ? supporterSession
      : undefined;
  const focus =
    !error && !historyPending && sessionFocusRecheck?.session.profileId === user?.profileId
      ? sessionFocusRecheck
      : undefined;
  // eslint-disable-next-line react/purity -- 復帰時にタイマーが遅れていても元の期限を使います。
  const pastDeadline = focus && (expired === focus || performance.now() >= focus.deadline);
  const retaining =
    (loading || revalidating) && focus && !pastDeadline && scope.session === focus.session;
  const session = verified ?? (retaining ? focus.session : undefined);
  const completed = verified ? focus : scope.completed;
  if (scope.session !== session || scope.completed !== completed) {
    const interrupted = scope.session !== session || (verified && pastDeadline);
    setScope({ session, completed, revision: scope.revision + (interrupted ? 1 : 0) });
  }

  useLayoutEffect(() => {
    if (!retaining || !focus) return;
    const timer = setTimeout(
      () => setExpired(focus),
      Math.max(0, focus.deadline - performance.now()),
    );
    const expireBeforePaint = () => {
      if (performance.now() >= focus.deadline) flushSync(() => setExpired(focus));
    };
    document.addEventListener("visibilitychange", expireBeforePaint);
    window.addEventListener("focus", expireBeforePaint);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", expireBeforePaint);
      window.removeEventListener("focus", expireBeforePaint);
    };
  }, [focus, retaining]);
  return {
    session,
    checking: Boolean(retaining),
    revision: scope.revision,
    historyPending,
  };
}

type Page = { hidden: boolean; online: boolean };
type HeaderResult = {
  profileId: string | null;
  scope: string;
  page: Page;
  publicPath?: string;
  image?: HeaderImage;
  reserve: boolean;
};

export function useProfileHeader(
  profileId: string | null,
  scope: string,
  checking?: boolean,
  publicPath?: string,
) {
  const [page, setPage] = useState<Page>(() => ({
    hidden: false,
    online: navigator.onLine !== false,
  }));
  const available = !page.hidden && page.online;
  const initialResult = (): HeaderResult => ({
    profileId,
    scope,
    page,
    publicPath,
    image: profileId && available ? readCachedHeader(profileId, scope) : undefined,
    reserve: Boolean(profileId && available && hasDisplayedHeader(profileId, publicPath)),
  });
  const [result, setResult] = useState(initialResult);
  if (
    result.profileId !== profileId ||
    result.scope !== scope ||
    result.page !== page ||
    result.publicPath !== publicPath
  )
    setResult(initialResult());

  const lifecycle = useRef<{
    refresh: () => void;
    synchronize: () => void;
    invalidate: () => void;
    onLoad: (src: string) => void;
    onError: (src: string) => void;
  }>(null);
  const refresh = useCallback(() => lifecycle.current?.refresh(), []);
  const onLoad = useCallback((src: string) => lifecycle.current?.onLoad(src), []);
  const onError = useCallback((src: string) => lifecycle.current?.onError(src), []);
  const focusPending = useEffectEvent(() => checking === true);
  const watchesFocus = useEffectEvent(() => checking === undefined);

  useLayoutEffect(() => {
    const pagehide = () =>
      flushSync(() => {
        lifecycle.current?.invalidate();
        setPage((current) => ({ ...current, hidden: true }));
      });
    const pageshow = (event: PageTransitionEvent) => {
      if (event.persisted) setPage((current) => ({ ...current, hidden: false }));
    };
    const online = () => setPage((current) => ({ ...current, online: true }));
    const offline = () =>
      flushSync(() => {
        lifecycle.current?.invalidate();
        setPage((current) => ({ ...current, online: false }));
      });
    window.addEventListener("pagehide", pagehide);
    window.addEventListener("pageshow", pageshow);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    return () => {
      window.removeEventListener("pagehide", pagehide);
      window.removeEventListener("pageshow", pageshow);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
    };
  }, []);

  useLayoutEffect(() => {
    if (!profileId || !available) return;
    const id = profileId;
    const metadataUrl = profileHeaderMetadataUrl(profileId);
    let loaded = takeCachedHeader(id, scope);
    let request: AbortController | undefined;
    let renewal: ReturnType<typeof setTimeout>;
    let timeout: ReturnType<typeof setTimeout>;
    let expiry: ReturnType<typeof setTimeout>;

    function publish(image: HeaderImage | undefined, reserve = false) {
      setResult((current) =>
        current.profileId === id &&
        current.scope === scope &&
        current.page === page &&
        current.publicPath === publicPath
          ? { ...current, image, reserve }
          : current,
      );
    }
    function clearImage(reserve = false) {
      clearTimeout(expiry);
      if (loaded) URL.revokeObjectURL(loaded.src);
      loaded = undefined;
      publish(undefined, reserve);
    }
    function scheduleExpiry() {
      clearTimeout(expiry);
      if (loaded) expiry = setTimeout(clearImage, profileHeaderMaxAgeMs - elapsed(loaded.start));
    }
    function stop() {
      request?.abort();
      request = undefined;
      clearTimeout(timeout);
      clearTimeout(renewal);
    }
    function synchronize() {
      if (focusPending()) stop();
      else if (!request) void check();
    }
    function refresh() {
      clearImage(Boolean(loaded) || hasDisplayedHeader(id, publicPath));
      void check();
    }
    function onResume() {
      if (loaded && elapsed(loaded.start) >= profileHeaderMaxAgeMs) flushSync(clearImage);
      if (!request) {
        clearTimeout(renewal);
        // visibilitychange と focus が続く復帰では、本人確認の開始を待ちます。
        renewal = setTimeout(check, 0);
      }
    }
    function onVisibility() {
      if (visible()) onResume();
      else stop();
    }
    function onFocus() {
      if (watchesFocus()) onResume();
    }
    async function check() {
      stop();
      if (!visible() || focusPending()) return;
      if (loaded && elapsed(loaded.start) >= profileHeaderMaxAgeMs) clearImage();
      const start = { wall: Date.now(), monotonic: performance.now() };
      const active = new AbortController();
      request = active;
      const current = () =>
        request === active && !active.signal.aborted && visible() && !focusPending();
      const withinRequestTime = () => {
        if (!current()) return false;
        if (elapsed(start) < requestTimeoutMs) return true;
        clearImage();
        return false;
      };
      timeout = setTimeout(() => {
        if (!current()) return;
        stop();
        clearImage();
        renewal = setTimeout(check, refreshMs - requestTimeoutMs);
      }, requestTimeoutMs);

      const init = { credentials: "omit", cache: "no-store", signal: active.signal } as const;
      try {
        const response = await fetch(metadataUrl, init);
        if (!withinRequestTime()) return;
        if (!response.ok) throw new Error("Profile header unavailable");
        const { imageUrl } = publicProfileHeaderSchema.parse(await response.json());
        if (!withinRequestTime()) return;
        if (imageUrl === null) {
          forgetDisplayedHeader(id, publicPath);
          clearImage();
          return;
        }
        if (!imageUrl.startsWith(`${metadataUrl}/`)) throw new Error("Invalid profile header URL");
        if (loaded && elapsed(loaded.start) >= profileHeaderMaxAgeMs) clearImage();
        let src = loaded?.versionUrl === imageUrl ? loaded.src : undefined;
        if (!src) {
          if (loaded) clearImage(true);
          const file = await fetch(imageUrl, init);
          if (!withinRequestTime()) return;
          if (!file.ok) throw new Error("Profile header image unavailable");
          const blob = await file.blob();
          if (!withinRequestTime()) return;
          if (blob.type !== "image/webp" || blob.size === 0 || blob.size > profileHeaderImageLimit)
            throw new Error("Invalid profile header image");
          src = URL.createObjectURL(blob);
        }
        loaded = { versionUrl: imageUrl, src, start };
        scheduleExpiry();
        publish(loaded);
      } catch {
        if (current()) clearImage();
      } finally {
        if (current()) {
          clearTimeout(timeout);
          request = undefined;
          renewal = setTimeout(check, Math.max(0, refreshMs - elapsed(start)));
        }
      }
    }
    lifecycle.current = {
      refresh,
      synchronize,
      invalidate: () => clearImage(),
      onLoad: (src) => {
        if (loaded?.src === src) markDisplayedHeader(id, publicPath);
      },
      onError: (src) => {
        if (loaded?.src === src) clearImage();
      },
    };
    if (loaded) {
      scheduleExpiry();
      publish(loaded);
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    return () => {
      stop();
      clearTimeout(expiry);
      if (loaded) keepCachedHeader(id, scope, loaded);
      lifecycle.current = null;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [profileId, scope, page, available, publicPath]);

  useLayoutEffect(() => {
    lifecycle.current?.synchronize();
  }, [profileId, scope, page, checking, publicPath]);

  return {
    src:
      result.image && elapsed(result.image.start) < profileHeaderMaxAgeMs
        ? result.image.src
        : undefined,
    reserve: result.reserve,
    onLoad,
    onError,
    available,
    refresh,
  };
}
