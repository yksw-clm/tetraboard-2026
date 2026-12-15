import { parseSession, sessionTimeoutMs, type SessionState } from "./session.ts";

export const session = $state<{ current: SessionState }>({ current: { status: "loading" } });
let checking = $state(false);
export function checkingSession() {
  return checking;
}
let version = 0;
let latest: { promise: Promise<boolean>; pending: boolean } | undefined;
let finish: ((result: boolean | Promise<boolean>) => void) | undefined;
export function latestSessionCheck() {
  return latest;
}
let confirmedAt = -Infinity;
let channel: BroadcastChannel | undefined;
function identity() {
  const state = session.current;
  return state.status === "signed-in"
    ? (state.user.profileId ?? state.user.username ?? null)
    : null;
}

/** 本人が変わった後に、古い確認結果で通知の取得先を戻さないようにします。 */
export async function loadSession(
  fetcher: typeof fetch = fetch,
  background = false,
): Promise<void> {
  // 置き換え前の確認を待っている入室処理にも、最新の確認結果を渡します。
  const previous = finish;
  const promise = new Promise<boolean>((resolve) => {
    finish = resolve;
  });
  const check = { promise, pending: true };
  latest = check;
  checking = true;
  previous?.(promise);
  const success = await refreshSession(fetcher, background);
  if (latest !== check) return;
  check.pending = false;
  checking = false;
  finish?.(success);
  finish = undefined;
}

async function refreshSession(fetcher: typeof fetch, background: boolean) {
  const request = ++version;
  try {
    const response = await fetcher("/api/account/session", {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(sessionTimeoutMs),
    });
    const next: SessionState = response.ok
      ? parseSession(
          await response.json(),
          response.headers.get("X-Supporter-Viewer-Ref"),
          response.headers.get("X-Room-Entry-Session-Ref"),
        )
      : { status: "error" };
    if (request !== version) return false;
    if (next.status !== "error") confirmedAt = Date.now();
    if (
      (!background || next.status !== "error") &&
      JSON.stringify(next) !== JSON.stringify(session.current)
    )
      session.current = next;
    return next.status !== "error";
  } catch {
    if (request === version && !background) session.current = { status: "error" };
    return false;
  }
}
export function acceptEntrySession(next: SessionState) {
  version++;
  confirmedAt = Date.now();
  const previous = identity();
  session.current = next;
  if (previous !== identity()) channel?.postMessage(identity());
}
export function signedOut() {
  version++;
  session.current = { status: "signed-out" };
  channel?.postMessage(null);
}
export function watchSession() {
  const recheck = () => {
    session.current = { status: "loading" };
    void loadSession();
  };
  function connect() {
    try {
      channel = new BroadcastChannel("tetraboard:account-session");
      channel.onmessage = ({ data }) => {
        if ((data === null || typeof data === "string") && identity() !== data) recheck();
      };
    } catch {
      /* タブ間通信が使えない場合も復帰時に確認します。 */
    }
  }
  function focus() {
    if (
      !document.hidden &&
      Date.now() - confirmedAt >= 60000 &&
      session.current.status !== "loading"
    )
      void loadSession(fetch, true);
  }
  function disconnect() {
    channel?.close();
    channel = undefined;
  }
  function restore(event: PageTransitionEvent) {
    if (event.persisted) {
      connect();
      recheck();
    }
  }
  connect();
  void loadSession();
  window.addEventListener("focus", focus);
  window.addEventListener("pageshow", restore);
  window.addEventListener("pagehide", disconnect);
  return () => {
    version++;
    disconnect();
    window.removeEventListener("focus", focus);
    window.removeEventListener("pageshow", restore);
    window.removeEventListener("pagehide", disconnect);
  };
}
