import { loadSession } from "./session.svelte.ts";

export type PendingMerge = {
  guestName: string;
  isNewTarget?: boolean;
  roomRegistrationId?: string;
};

export async function guestMergeRequest(method: "GET" | "POST" | "DELETE", signal?: AbortSignal) {
  const response = await fetch("/api/account/guest-merge", {
    method,
    signal,
    credentials: "same-origin",
    cache: "no-store",
  });
  const body = (await response.json().catch(() => null)) as {
    pending?: PendingMerge | null;
    message?: string;
  } | null;
  if (response.status === 401 && !signal?.aborted) void loadSession(fetch, true);
  if (!response.ok)
    throw new Error(body?.message ?? "通信に失敗しました。もう一度お試しください。");
  if (method === "GET" && body?.pending === undefined) throw new Error();
  return body?.pending ?? null;
}

export function afterGuestMerge(pathname: string, search: string) {
  const params = new URLSearchParams(search);
  params.delete("guestMerge");
  params.delete("linkResult");
  params.delete("linkAttempt");
  return pathname + (params.size ? `?${params}` : "");
}

export function consumeSupporterSetupReturn() {
  return !!readSupporterSetupReturn(true);
}
export function readSupporterSetupReturn(consume = false) {
  const key = "tetraboard:supporter-setup-return";
  try {
    const saved = sessionStorage.getItem(key);
    if (saved === null) return false;
    // React と同じく、不正な値や期限切れの記録も一度読み取ったら残しません。
    if (consume) sessionStorage.removeItem(key);
    const value: unknown = JSON.parse(saved);
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      Object.keys(value).length !== 2
    )
      return false;
    const { viewerRef, startedAt } = value as Record<string, unknown>;
    if (
      typeof viewerRef !== "string" ||
      !/^[A-Za-z0-9_-]{22}$/.test(viewerRef) ||
      typeof startedAt !== "number"
    )
      return false;
    const age = Date.now() - startedAt;
    return age >= 0 && age < 60 * 60_000 ? { viewerRef, startedAt } : false;
  } catch {
    return false;
  }
}
