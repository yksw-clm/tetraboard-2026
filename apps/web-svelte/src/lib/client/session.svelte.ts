import { parseSession, sessionTimeoutMs, type SessionState } from "./session.ts";

export const session = $state<{ current: SessionState }>({ current: { status: "loading" } });

/** 今と同じ API と Cookie でログイン状態を読みます。React の画面と同じ状態を見ます。 */
export async function loadSession(fetcher: typeof fetch = fetch): Promise<void> {
  try {
    const response = await fetcher("/api/account/session", {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(sessionTimeoutMs),
    });
    session.current = response.ok ? parseSession(await response.json()) : { status: "error" };
  } catch {
    session.current = { status: "error" };
  }
}
