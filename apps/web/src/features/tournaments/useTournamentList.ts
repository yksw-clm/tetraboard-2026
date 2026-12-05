import { useCallback, useEffect, useRef, useState } from "react";
import {
  avatarFrameMaxAgeMs,
  avatarFrameRefreshMs,
  tiedWinnerAvatarFrames,
  type TournamentListItem,
} from "@tetraboard/protocol";
import type { GameId } from "@tetraboard/protocol/games";
import { readTournamentList } from "./tournamentApi";

type Game = GameId | "all";
type WinnerSnapshot = { winners: TournamentListItem["winners"]; expiresAt: number };
type TimedTournament = TournamentListItem & { winnerSnapshot?: WinnerSnapshot };
type Page = {
  game: Game;
  tournaments: TimedTournament[];
  nextCursor: string | null;
  loaded: boolean;
  pending: "refresh" | "more" | null;
  error: string | null;
  recheckWinners?: boolean;
};
function emptyPage(game: Game): Page {
  return { game, tournaments: [], nextCursor: null, loaded: false, pending: null, error: null };
}
function checkPage(
  game: Game,
  tournaments: TournamentListItem[],
  nextCursor: string | null,
  seenCursors: Set<string>,
) {
  if (tournaments.some((tournament) => game !== "all" && tournament.game !== game))
    throw new Error("大会一覧の取得条件が一致しませんでした。");
  if (nextCursor && seenCursors.has(nextCursor))
    throw new Error("大会一覧の続きを取得できませんでした。");
}

function winnerPresentation(winners: TournamentListItem["winners"]) {
  return JSON.stringify(winners.map(({ name, avatarUrl, isGuest }) => [name, avatarUrl, isGuest]));
}

function withoutWinnerSnapshot(tournament: TimedTournament) {
  return { ...tournament, winnerSnapshot: undefined };
}

export function useTournamentList(game: Game) {
  const [page, setPage] = useState(() => emptyPage(game));
  const savingFrame = useRef(false);
  const nextFrameCheck = useRef(0);
  const request = useRef<AbortController | null>(null);
  const pageCount = useRef(1);
  const consumedCursors = useRef(new Set<string>());
  const pagesWithTies = useRef(new Set<string | undefined>());
  const currentPage = page.game === game ? page : emptyPage(game);

  useEffect(() => {
    const now = Date.now();
    const deadlines = currentPage.tournaments.flatMap((tournament) =>
      (tournament.winnerSnapshot?.expiresAt ?? 0) > now &&
      tournament.winnerSnapshot?.winners.some((winner) => winner.avatarFrame)
        ? [tournament.winnerSnapshot.expiresAt]
        : [],
    );
    if (!deadlines.length) return;
    const timer = setTimeout(
      () => {
        const now = Date.now();
        setPage((previous) => ({
          ...previous,
          tournaments: previous.tournaments.map((item) =>
            (item.winnerSnapshot?.expiresAt ?? 0) > now ? item : withoutWinnerSnapshot(item),
          ),
        }));
      },
      Math.min(...deadlines) - now,
    );
    return () => clearTimeout(timer);
  }, [currentPage.tournaments]);

  const refresh = useCallback(async () => {
    if (request.current || document.visibilityState !== "visible" || navigator.onLine === false)
      return;
    const controller = new AbortController();
    request.current = controller;
    const startedAt = Date.now();
    const readFrames = !savingFrame.current && startedAt >= nextFrameCheck.current;
    setPage((previous) => ({
      ...(previous.game === game ? previous : emptyPage(game)),
      pending: "refresh",
    }));
    try {
      const collected = new Map<number, TimedTournament>();
      const seenCursors = new Set<string>();
      const nextPagesWithTies = new Set<string | undefined>();
      let cursor: string | undefined;
      let nextCursor: string | null = null;
      let loadedPages = 0;
      do {
        if (cursor) seenCursors.add(cursor);
        const expiresAt = Date.now() + avatarFrameMaxAgeMs;
        const frameScope = readFrames
          ? "1"
          : !savingFrame.current && pagesWithTies.current.has(cursor)
            ? tiedWinnerAvatarFrames
            : undefined;
        const data = await readTournamentList(game, cursor, controller.signal, frameScope);
        if (controller.signal.aborted) return;
        checkPage(game, data.tournaments, data.nextCursor, seenCursors);
        for (const tournament of data.tournaments) {
          const tied = tournament.winners.length > 1;
          if (tied) nextPagesWithTies.add(cursor);
          collected.set(tournament.id, {
            ...tournament,
            ...(frameScope === "1" || (tied && frameScope === tiedWinnerAvatarFrames)
              ? { winnerSnapshot: { winners: tournament.winners, expiresAt } }
              : {}),
          });
        }
        nextCursor = data.nextCursor;
        cursor = nextCursor ?? undefined;
        loadedPages++;
      } while (cursor && loadedPages < pageCount.current);
      pageCount.current = loadedPages;
      consumedCursors.current = seenCursors;
      pagesWithTies.current = nextPagesWithTies;
      if (readFrames) nextFrameCheck.current = startedAt + avatarFrameRefreshMs;
      setPage((previous) => {
        const prior = new Map(previous.tournaments.map((item) => [item.id, item]));
        let recheckWinners = false;
        const tournaments = [...collected.values()].map((item) => {
          if (item.winnerSnapshot || item.status !== "finished") return item;
          // 同率の行順は公開IDの編集で変わるため、枠付き応答の行と結び付けられません。
          if (item.winners.length > 1) return item;
          const snapshot = prior.get(item.id)?.winnerSnapshot;
          if (
            snapshot?.winners.length === 1 &&
            winnerPresentation(item.winners) === winnerPresentation(snapshot.winners)
          )
            return { ...item, winnerSnapshot: snapshot };
          recheckWinners ||= Boolean(
            previous.loaded && !savingFrame.current && item.winners.length,
          );
          return item;
        });
        return {
          game,
          tournaments,
          nextCursor,
          loaded: true,
          pending: null,
          error: null,
          recheckWinners,
        };
      });
    } catch {
      if (!controller.signal.aborted) {
        nextFrameCheck.current = 0;
        setPage((previous) => ({
          ...(previous.game === game ? previous : emptyPage(game)),
          pending: null,
          error: "大会一覧を取得できませんでした。",
          tournaments: previous.tournaments.map(withoutWinnerSnapshot),
        }));
      }
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, [game]);

  useEffect(() => {
    nextFrameCheck.current = 0;
    pageCount.current = 1;
    consumedCursors.current = new Set();
    pagesWithTies.current = new Set();
    const timeout = window.setTimeout(() => void refresh(), 0);
    const interval = window.setInterval(() => void refresh(), 5000);
    const reset = () => {
      nextFrameCheck.current = 0;
      request.current?.abort();
      request.current = null;
      setPage((previous) => ({
        ...previous,
        pending: null,
        tournaments: previous.tournaments.map(withoutWinnerSnapshot),
      }));
      void refresh();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) reset();
    };
    const frameChange = (event: Event) => {
      savingFrame.current = (event as CustomEvent<boolean>).detail === true;
      reset();
    };
    document.addEventListener("visibilitychange", reset);
    window.addEventListener("pageshow", restore);
    window.addEventListener("online", reset);
    window.addEventListener("offline", reset);
    window.addEventListener("avatarframechange", frameChange);
    return () => {
      request.current?.abort();
      request.current = null;
      window.clearTimeout(timeout);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", reset);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("online", reset);
      window.removeEventListener("offline", reset);
      window.removeEventListener("avatarframechange", frameChange);
    };
  }, [refresh]);

  useEffect(() => {
    if (!currentPage.recheckWinners) return;
    const timer = setTimeout(() => {
      nextFrameCheck.current = 0;
      void refresh();
    }, 0);
    return () => clearTimeout(timer);
  }, [currentPage.recheckWinners, refresh]);

  async function more() {
    const cursor = currentPage.nextCursor;
    if (
      !cursor ||
      request.current ||
      document.visibilityState !== "visible" ||
      navigator.onLine === false
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    setPage((previous) => ({ ...previous, pending: "more" }));
    try {
      const expiresAt = Date.now() + avatarFrameMaxAgeMs;
      const readFrames = !savingFrame.current;
      const data = await readTournamentList(
        game,
        cursor,
        controller.signal,
        readFrames ? "1" : undefined,
      );
      if (controller.signal.aborted) return;
      const seenCursors = new Set([...consumedCursors.current, cursor]);
      checkPage(game, data.tournaments, data.nextCursor, seenCursors);
      consumedCursors.current = seenCursors;
      if (data.tournaments.some((tournament) => tournament.winners.length > 1))
        pagesWithTies.current.add(cursor);
      pageCount.current++;
      setPage((previous) => ({
        game,
        tournaments: [
          ...new Map(
            [
              ...previous.tournaments,
              ...data.tournaments.map((item) => ({
                ...item,
                ...(readFrames ? { winnerSnapshot: { winners: item.winners, expiresAt } } : {}),
              })),
            ].map((tournament) => [tournament.id, tournament]),
          ).values(),
        ],
        nextCursor: data.nextCursor,
        loaded: true,
        pending: null,
        error: null,
      }));
    } catch {
      if (!controller.signal.aborted)
        setPage((previous) => ({
          ...previous,
          pending: null,
          error: "続きの大会一覧を取得できませんでした。",
          tournaments: previous.tournaments.map(withoutWinnerSnapshot),
        }));
    } finally {
      if (request.current === controller) request.current = null;
    }
  }
  return { ...currentPage, refresh, more };
}
