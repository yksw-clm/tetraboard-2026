import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import type { TournamentLobbySections } from "@tetraboard/protocol";
import { isGameViewPath } from "../../shared/siteNavigation";
import { readLobbyTournaments, sameTournamentSections } from "./tournamentLobbyApi";
import { ActiveTournamentsContext } from "./useActiveTournaments";

export function ActiveTournamentProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const enabled = !isGameViewPath(pathname);
  const [sections, setSections] = useState<TournamentLobbySections>();
  const [serverNowMs, setServerNowMs] = useState(0);
  const clock = useRef<{
    data: TournamentLobbySections;
    receivedAt: number;
  } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let request: AbortController | null = null;
    let deadline: number | undefined;
    function scheduleClock(publish: boolean) {
      window.clearTimeout(deadline);
      const sample = clock.current;
      if (!sample) return;
      const now = sample.data.serverTimeMs + Math.max(0, performance.now() - sample.receivedAt);
      if (publish) setServerNowMs(now);
      if (document.visibilityState !== "visible") return;
      let next = Infinity;
      for (const { startsAtMs, endsAtMs, status } of [
        ...sample.data.upcoming,
        ...sample.data.current,
      ]) {
        if (status === "settling" || status === "finished") continue;
        const boundary = startsAtMs > now ? startsAtMs : endsAtMs;
        if (boundary > now) next = Math.min(next, boundary);
      }
      if (Number.isFinite(next))
        deadline = window.setTimeout(
          () => scheduleClock(true),
          Math.min(Math.ceil(next - now), 2147483647),
        );
    }
    async function load() {
      if (disposed || request || document.visibilityState !== "visible") return;
      const controller = new AbortController();
      request = controller;
      try {
        // 全ゲームの公開情報をまとめて取得し、本人の参加状態は取得しません。
        const data = await readLobbyTournaments("all", controller.signal);
        if (!disposed && !controller.signal.aborted) {
          const receivedAt = performance.now();
          const previous = clock.current;
          const changed = !previous || !sameTournamentSections(previous.data, data);
          if (!changed && previous.data.serverTimeMs === data.serverTimeMs) return;
          clock.current = { data, receivedAt };
          if (changed) setSections(data);
          const estimated = previous
            ? previous.data.serverTimeMs + Math.max(0, receivedAt - previous.receivedAt)
            : 0;
          const crossedBoundary = [...data.current, ...data.upcoming].some(
            ({ startsAtMs, endsAtMs, status }) =>
              (status === "upcoming" || status === "active") &&
              (startsAtMs <= estimated !== startsAtMs <= data.serverTimeMs ||
                endsAtMs <= estimated !== endsAtMs <= data.serverTimeMs),
          );
          scheduleClock(changed || crossedBoundary);
        }
      } catch {
        // 取得済み情報は期限まで保持し、初回失敗時は案内を出しません。
      } finally {
        if (request === controller) request = null;
      }
    }
    const initial = window.setTimeout(() => void load(), 0);
    const refresh = window.setInterval(() => void load(), 5000);
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") scheduleClock(true);
    }, 1000);
    const visibility = () => {
      scheduleClock(true);
      if (document.visibilityState === "visible") void load();
      else {
        request?.abort();
        request = null;
      }
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      disposed = true;
      request?.abort();
      window.clearTimeout(initial);
      window.clearInterval(refresh);
      window.clearInterval(tick);
      window.clearTimeout(deadline);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [enabled]);

  const tournaments =
    enabled && sections
      ? sections.current.filter(
          (tournament) =>
            tournament.status === "active" &&
            tournament.startsAtMs <= serverNowMs &&
            serverNowMs < tournament.endsAtMs,
        )
      : [];
  return (
    <ActiveTournamentsContext
      value={{ tournaments, sections: enabled ? sections : undefined, serverNowMs }}
    >
      {children}
    </ActiveTournamentsContext>
  );
}
