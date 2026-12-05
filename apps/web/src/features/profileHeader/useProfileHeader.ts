import {
  profileHeaderImageLimit,
  profileHeaderMetadataUrl,
  publicProfileHeaderSchema,
} from "@tetraboard/protocol/profile-header";
import { useCallback, useEffect, useRef, useState } from "react";

const maxAgeMs = 60_000;
const refreshMs = 45_000;
const requestTimeoutMs = 15_000;

const visible = () => document.visibilityState !== "hidden" && navigator.onLine !== false;

type HeaderImage = { profileId: string; scope: string; src: string };

export function useProfileHeader(profileId: string | null, scope: string) {
  const [image, setImage] = useState<HeaderImage>();
  const refreshRef = useRef<() => void>(null);
  const refresh = useCallback(() => refreshRef.current?.(), []);
  useEffect(() => {
    if (!profileId) return;
    const metadataUrl = profileHeaderMetadataUrl(profileId);
    let loaded: { versionUrl: string; src: string } | undefined;
    let request: AbortController | undefined;
    let renewal: ReturnType<typeof setTimeout>;
    let timeout: ReturnType<typeof setTimeout>;
    let expiry: ReturnType<typeof setTimeout>;

    function clearImage() {
      clearTimeout(expiry);
      if (loaded) URL.revokeObjectURL(loaded.src);
      loaded = undefined;
      setImage(undefined);
    }
    function stop() {
      request?.abort();
      request = undefined;
      clearTimeout(timeout);
      clearTimeout(renewal);
    }
    function reset() {
      stop();
      clearImage();
      if (visible()) void check();
    }
    function suspend() {
      stop();
      clearImage();
    }
    function resume(event: PageTransitionEvent) {
      if (event.persisted) reset();
    }
    async function check() {
      stop();
      if (!visible() || !profileId) return;
      const startedAt = Date.now();
      const monotonicStart = performance.now();
      const age = () => Math.max(Date.now() - startedAt, performance.now() - monotonicStart);
      const active = new AbortController();
      request = active;
      const current = () => request === active && !active.signal.aborted && visible();
      timeout = setTimeout(() => {
        if (!current()) return;
        suspend();
        renewal = setTimeout(check, refreshMs - requestTimeoutMs);
      }, requestTimeoutMs);

      const init = { credentials: "omit", cache: "no-store", signal: active.signal } as const;
      try {
        const response = await fetch(metadataUrl, init);
        if (!response.ok) throw new Error("Profile header unavailable");
        const { imageUrl } = publicProfileHeaderSchema.parse(await response.json());
        if (!current()) return;
        if (!imageUrl || !imageUrl.startsWith(`${metadataUrl}/`)) {
          clearImage();
          return;
        }
        if (loaded?.versionUrl !== imageUrl) {
          clearImage();
          const file = await fetch(imageUrl, init);
          if (!file.ok) throw new Error("Profile header image unavailable");
          const blob = await file.blob();
          if (!current()) return;
          if (blob.type !== "image/webp" || blob.size === 0 || blob.size > profileHeaderImageLimit)
            return;
          loaded = { versionUrl: imageUrl, src: URL.createObjectURL(blob) };
        }
        if (age() >= maxAgeMs) {
          clearImage();
          return;
        }
        clearTimeout(expiry);
        expiry = setTimeout(clearImage, maxAgeMs - age());
        setImage({ profileId, scope, src: loaded.src });
      } catch {
        if (current()) clearImage();
      } finally {
        if (current()) {
          clearTimeout(timeout);
          renewal = setTimeout(check, Math.max(0, refreshMs - age()));
        }
      }
    }
    refreshRef.current = reset;
    document.addEventListener("visibilitychange", reset);
    window.addEventListener("pagehide", suspend);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", reset);
    window.addEventListener("offline", reset);
    reset();
    return () => {
      suspend();
      refreshRef.current = null;
      document.removeEventListener("visibilitychange", reset);
      window.removeEventListener("pagehide", suspend);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", reset);
      window.removeEventListener("offline", reset);
    };
  }, [profileId, scope]);
  return {
    src:
      image?.profileId === profileId && image.scope === scope && visible() ? image.src : undefined,
    refresh,
  };
}
