import { loadSession, session } from "./session.svelte.ts";
export async function accountRequest(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(path, { ...init, credentials: "same-origin", cache: "no-store" });
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  if (response.status === 401 && session.current.status === "signed-in") void loadSession();
  if (!response.ok) throw Error(body?.message ?? "通信に失敗しました。もう一度お試しください。");
  return body;
}
