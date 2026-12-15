import { publicSupporterBadgeSchema, supporterBadgePlayerPath } from "@tetraboard/protocol";

type ImageFile = { version: string; src: string };
type Header = ImageFile | null;
const displayed = new Map<string, string>();
const maxAge = 60000;
export function watch<T>(
  refresh: number,
  timeout: number,
  read: (init: RequestInit, current: T | null) => Promise<T | null>,
  publish: (value: T | null) => void,
  release?: (value: T) => void,
) {
  let active: AbortController | undefined;
  let current: T | null = null;
  let expires: ReturnType<typeof setTimeout>;
  let renewal: ReturnType<typeof setTimeout>;
  let timer: ReturnType<typeof setTimeout>;
  let age = () => Infinity;
  function clear() {
    clearTimeout(expires);
    if (current !== null) release?.(current);
    current = null;
    publish(null);
  }
  function stop() {
    active?.abort();
    active = undefined;
    clearTimeout(renewal);
    clearTimeout(timer);
  }
  function reset() {
    stop();
    clear();
  }
  function visible() {
    return document.visibilityState !== "hidden" && navigator.onLine !== false;
  }
  async function check(event?: Event) {
    if (!visible()) return stop();
    if (age() >= maxAge) clear();
    if (active) return;
    clearTimeout(renewal);
    const start = Date.now(),
      clock = performance.now();
    const elapsed = () => Math.max(Date.now() - start, performance.now() - clock);
    const request = new AbortController();
    active = request;
    function next() {
      active = undefined;
      clearTimeout(timer);
      renewal = setTimeout(check, Math.max(0, refresh - elapsed()));
    }
    function fail() {
      if (release || !event) clear();
      next();
    }
    timer = setTimeout(() => {
      request.abort();
      fail();
    }, timeout);
    try {
      const value = await read(
        { credentials: "omit", cache: "no-store", signal: request.signal },
        current,
      );
      if (request.signal.aborted || elapsed() >= timeout || !visible()) {
        if (value !== null && value !== current) release?.(value);
        if (!request.signal.aborted) fail();
        return;
      }
      if (current !== null && current !== value) release?.(current);
      current = value;
      age = elapsed;
      clearTimeout(expires);
      expires = setTimeout(clear, maxAge - age());
      publish(value);
      next();
    } catch {
      if (!request.signal.aborted) fail();
    }
  }
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pagehide", reset);
  window.addEventListener("offline", reset);
  window.addEventListener("online", check);
  window.addEventListener("focus", check);
  window.addEventListener("pageshow", check);
  void check();
  return {
    clear,
    stop: () => {
      reset();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pagehide", reset);
      window.removeEventListener("offline", reset);
      window.removeEventListener("online", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
    },
  };
}
export function watchDecorations(
  id: string,
  path: string,
  header: (src: string | undefined, reserve: boolean) => void,
  badge?: (months: number | null) => void,
) {
  const url = "/api/players/" + id + "/header";
  const image = watch<ImageFile>(
    45000,
    15000,
    async (init, current): Promise<Header> => {
      const response = await fetch(url, init);
      if (!response.ok) throw new Error();
      const metadata: unknown = await response.json();
      if (
        !metadata ||
        typeof metadata !== "object" ||
        !("imageUrl" in metadata) ||
        Object.keys(metadata).length !== 1
      )
        throw new Error();
      const { imageUrl } = metadata;
      if (imageUrl === null) {
        if (!init.signal?.aborted && displayed.get(path) === id) displayed.delete(path);
        return null;
      }
      if (
        typeof imageUrl !== "string" ||
        !imageUrl.startsWith(url + "/") ||
        !/^[0-9a-f-]{36}$/.test(imageUrl.slice(url.length + 1))
      )
        throw new Error();
      if (current?.version === imageUrl) return current;
      if (current && !init.signal?.aborted) header(undefined, true);
      const file = await fetch(imageUrl, init);
      if (!file.ok) throw new Error();
      const blob = await file.blob();
      if (blob.type !== "image/webp" || !blob.size || blob.size > 1024 * 1024) throw new Error();
      return { version: imageUrl, src: URL.createObjectURL(blob) };
    },
    (value) => header(value?.src, false),
    (value) => URL.revokeObjectURL(value.src),
  );
  if (displayed.get(path) === id) header(undefined, true);
  const supporter =
    badge &&
    watch<number>(
      50000,
      10000,
      async (init) => {
        const response = await fetch(
          "/api" + supporterBadgePlayerPath.replace(":profileId", id),
          init,
        );
        if (!response.ok) throw new Error();
        return publicSupporterBadgeSchema.parse(await response.json()).months;
      },
      badge,
    );
  return {
    loaded: () => displayed.set(path, id),
    failed: image.clear,
    stop() {
      image.stop();
      supporter?.stop();
    },
  };
}
