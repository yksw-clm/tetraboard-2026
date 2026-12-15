import {
  avatarFrameMaxAgeMs,
  avatarFrameRefreshMs,
  avatarFrameTimeoutMs,
  getTournamentSettings,
  tournamentLobbySectionsSchema,
  type TournamentLobbySections,
  type SupporterAvatarFrame,
} from "@tetraboard/protocol";
import type { GameId } from "@tetraboard/protocol/games";
export type ActiveTournament = { id: number; name: string; game: GameId; others: number };
export function watchTournaments(update: (active?: ActiveTournament) => void) {
  const api = new URL("/api/tournaments/", location.origin);
  const endpoint = new URL("lobby", api);
  endpoint.search = new URLSearchParams({ view: "sections", game: "all" }).toString();
  let data: TournamentLobbySections | undefined;
  let received = 0;
  let pending: AbortController | undefined;
  let deadline: ReturnType<typeof setTimeout>;
  function tick() {
    clearTimeout(deadline);
    if (!data || document.hidden) return;
    const now = data.serverTimeMs + performance.now() - received;
    const active = data.current.filter(
      (t) => t.status === "active" && t.startsAtMs <= now && now < t.endsAtMs,
    );
    const first = active[0];
    update(
      first
        ? {
            id: first.id,
            name: first.name,
            game: getTournamentSettings(first).game,
            others: active.length - 1,
          }
        : undefined,
    );
    const next = Math.min(
      ...data.current.flatMap((t) => [t.startsAtMs, t.endsAtMs]).filter((time) => time > now),
    );
    if (Number.isFinite(next))
      deadline = setTimeout(tick, Math.min(Math.ceil(next - now), 2147483647));
  }
  async function load() {
    if (document.hidden) {
      pending?.abort();
      pending = undefined;
      return;
    }
    if (pending) return;
    const controller = new AbortController();
    pending = controller;
    try {
      const response = await fetch(endpoint, {
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      const value = tournamentLobbySectionsSchema.parse(await response.json());
      if (!controller.signal.aborted) {
        data = value;
        received = performance.now();
        tick();
      }
    } catch {
      /* 取得済みの開催情報は期限まで保持します。 */
    } finally {
      if (controller === pending) pending = undefined;
    }
  }
  function visibility() {
    tick();
    void load();
  }
  void load();
  const timer = setInterval(load, 5000);
  document.addEventListener("visibilitychange", visibility);
  return () => {
    pending?.abort();
    clearInterval(timer);
    clearTimeout(deadline);
    document.removeEventListener("visibilitychange", visibility);
  };
}
export function watchFrame(viewer: string, update: (frame?: SupporterAvatarFrame) => void) {
  let pending: AbortController | undefined;
  let expiry: ReturnType<typeof setTimeout>;
  async function load() {
    if (document.hidden || !navigator.onLine) {
      pending?.abort();
      pending = undefined;
      return;
    }
    if (pending) return;
    const controller = new AbortController();
    pending = controller;
    const start = Date.now();
    try {
      const response = await fetch("/api/account/supporter/avatar-frame", {
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(avatarFrameTimeoutMs)]),
      });
      const value: SupporterAvatarFrame | null = response.ok ? await response.json() : null;
      if (controller.signal.aborted) return;
      clearTimeout(expiry);
      update(value?.viewerRef === viewer ? value : undefined);
      expiry = setTimeout(() => update(), start + avatarFrameMaxAgeMs - Date.now());
    } catch {
      /* 期限を過ぎた枠は表示しません。 */
    } finally {
      if (controller === pending) pending = undefined;
    }
  }
  void load();
  const timer = setInterval(load, avatarFrameRefreshMs);
  const events = ["focus", "online", "offline", "pageshow"];
  for (const event of events) window.addEventListener(event, load);
  document.addEventListener("visibilitychange", load);
  return () => {
    pending?.abort();
    clearInterval(timer);
    clearTimeout(expiry);
    for (const event of events) window.removeEventListener(event, load);
    document.removeEventListener("visibilitychange", load);
  };
}
