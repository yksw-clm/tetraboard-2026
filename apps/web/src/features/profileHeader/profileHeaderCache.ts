export const profileHeaderMaxAgeMs = 60_000;

export type StartedAt = { wall: number; monotonic: number };
export const elapsed = (start: StartedAt) =>
  Math.max(Date.now() - start.wall, performance.now() - start.monotonic);

export type HeaderImage = { versionUrl: string; src: string; start: StartedAt };

const cachedImages = new Map<
  string,
  { scope: string; image: HeaderImage; expiry: ReturnType<typeof setTimeout> }
>();

function removeCachedImage(profileId: string) {
  const cached = cachedImages.get(profileId);
  if (!cached) return;
  clearTimeout(cached.expiry);
  cachedImages.delete(profileId);
  return cached;
}

export function readCachedHeader(profileId: string, scope: string) {
  const cached = cachedImages.get(profileId);
  if (cached?.scope === scope && elapsed(cached.image.start) < profileHeaderMaxAgeMs)
    return cached.image;
}

export function takeCachedHeader(profileId: string, scope: string) {
  const image = readCachedHeader(profileId, scope);
  const cached = removeCachedImage(profileId);
  if (cached && !image) URL.revokeObjectURL(cached.image.src);
  return image;
}

export function keepCachedHeader(profileId: string, scope: string, image: HeaderImage) {
  const previous = removeCachedImage(profileId);
  if (previous) URL.revokeObjectURL(previous.image.src);
  const remaining = profileHeaderMaxAgeMs - elapsed(image.start);
  if (remaining <= 0) {
    URL.revokeObjectURL(image.src);
    return;
  }
  const expiry = setTimeout(() => {
    const expired = removeCachedImage(profileId);
    if (expired) URL.revokeObjectURL(expired.image.src);
  }, remaining);
  cachedImages.set(profileId, { image, scope, expiry });
}

function clearCachedHeaders() {
  for (const profileId of cachedImages.keys()) {
    const cached = removeCachedImage(profileId);
    if (cached) URL.revokeObjectURL(cached.image.src);
  }
}

// 表示中の画像は画面が管理し、離れた画面の画像もオフラインや履歴退避で外します。
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", clearCachedHeaders);
  window.addEventListener("offline", clearCachedHeaders);
}

const publicHeaders = new Map<string, string>();
const storageKey = (profileId: string) => `tetraboard:profile-header:${profileId}`;

export function rememberedPublicHeader(path: string) {
  return publicHeaders.get(path);
}

export function hasDisplayedHeader(profileId: string, publicPath?: string) {
  if (publicPath !== undefined) return rememberedPublicHeader(publicPath) === profileId;
  try {
    return localStorage.getItem(storageKey(profileId)) === "1";
  } catch {
    return false;
  }
}

export function markDisplayedHeader(profileId: string, publicPath?: string) {
  if (publicPath !== undefined) {
    publicHeaders.set(publicPath, profileId);
    return;
  }
  try {
    localStorage.setItem(storageKey(profileId), "1");
  } catch {
    // 保存できないときもタブ内の画像は使えます。
  }
}

export function forgetDisplayedHeader(profileId: string, publicPath?: string) {
  if (publicPath !== undefined) {
    if (rememberedPublicHeader(publicPath) === profileId) publicHeaders.delete(publicPath);
    return;
  }
  try {
    localStorage.removeItem(storageKey(profileId));
  } catch {
    // 保存領域にアクセスできなくても、画面からは枠を外します。
  }
}
