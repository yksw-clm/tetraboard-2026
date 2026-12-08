import { useCallback, useEffect, useRef } from "react";
import {
  avatarFrameMaxAgeMs,
  avatarFrameRefreshMs,
  tiedWinnerAvatarFrames,
  type TournamentListItem,
} from "@tetraboard/protocol";
import type { GameId } from "@tetraboard/protocol/games";
import { keepFetchedValue, sameFetchedValue } from "../../shared/fetchStore";
import { useStableState } from "../../shared/useStableState";
import { readTournamentList } from "./tournamentApi";

type Game = GameId | "all";
type WinnerSnapshot = { winners: TournamentListItem["winners"] };
type TimedTournament = TournamentListItem & { winnerSnapshot?: WinnerSnapshot };
type ListRequest = {
  controller: AbortController;
  source: "auto" | "refresh" | "more";
  returning?: boolean;
};
// 同じ枠を確認し直したときは、表示を描き直さず期限だけを延長します。
const winnerDeadlines = new WeakMap<WinnerSnapshot, number>();
type Page = {
  game: Game;
  tournaments: TimedTournament[];
  nextCursor: string | null;
  loaded: boolean;
  pending: "refresh" | "more" | null;
  error: string | null;
  recheckWinners: boolean;
};
function emptyPage(game: Game): Page {
  return {
    game,
    tournaments: [],
    nextCursor: null,
    loaded: false,
    pending: null,
    error: null,
    recheckWinners: false,
  };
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

function winnerDeadline(snapshot?: WinnerSnapshot) {
  return (snapshot && winnerDeadlines.get(snapshot)) ?? 0;
}

export function freshTournamentWinners(tournament: TimedTournament) {
  const snapshot = tournament.winnerSnapshot;
  return winnerDeadline(snapshot) > Date.now() ? snapshot?.winners : undefined;
}

function withoutWinnerFrame(tournament: TimedTournament) {
  return winnerDeadline(tournament.winnerSnapshot)
    ? { ...tournament, winnerSnapshot: undefined }
    : tournament;
}

function expireWinnerFrames(page: Page, now: number, pending = page.pending) {
  const tournaments = page.tournaments.map((item) =>
    winnerDeadline(item.winnerSnapshot) > now ? item : withoutWinnerFrame(item),
  );
  return keepFetchedValue(page, { ...page, pending, tournaments });
}

function withWinnerSnapshot(tournament: TournamentListItem, expiresAt: number): TimedTournament {
  const { winners } = tournament;
  if (tournament.status !== "finished" || !winners.length) return tournament;
  const winnerSnapshot = { winners };
  if (winners.some((winner) => winner.avatarFrame)) winnerDeadlines.set(winnerSnapshot, expiresAt);
  return { ...tournament, winnerSnapshot };
}

export function useTournamentList(game: Game) {
  const [page, setPage] = useStableState(() => emptyPage(game));
  const savingFrame = useRef(false);
  const nextFrameCheck = useRef(0);
  const request = useRef<ListRequest | null>(null);
  const pageCount = useRef(1);
  const consumedCursors = useRef(new Set<string>());
  const pagesWithTies = useRef(new Set<string | undefined>());
  const currentPage = page.game === game ? page : emptyPage(game);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    function schedule() {
      const now = Date.now();
      let next = Infinity;
      for (const item of currentPage.tournaments) {
        const expiresAt = winnerDeadline(item.winnerSnapshot);
        if (expiresAt > now) next = Math.min(next, expiresAt);
      }
      if (!Number.isFinite(next)) return;
      timer = setTimeout(() => {
        const now = Date.now();
        setPage((previous) => expireWinnerFrames(previous, now));
        schedule();
      }, next - now);
    }
    schedule();
    return () => clearTimeout(timer);
  }, [currentPage.tournaments, setPage]);

  const refresh = useCallback(
    async (manual = false, returning = false) => {
      if (document.visibilityState !== "visible" || navigator.onLine === false) return;
      if (manual && request.current?.source === "more") return;
      setPage((previous) => {
        const current = previous.game === game ? previous : emptyPage(game);
        return manual && current.pending !== "refresh"
          ? { ...current, pending: "refresh" }
          : current;
      });
      if (request.current) {
        if (manual) request.current.source = "refresh";
        if (returning && request.current.source === "auto") request.current.returning = true;
        return;
      }
      const controller = new AbortController();
      const pending: ListRequest = { controller, source: manual ? "refresh" : "auto", returning };
      request.current = pending;
      const startedAt = Date.now();
      const readFrames = !savingFrame.current && startedAt >= nextFrameCheck.current;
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
            collected.set(
              tournament.id,
              frameScope === "1" || (tied && frameScope === tiedWinnerAvatarFrames)
                ? withWinnerSnapshot(tournament, expiresAt)
                : tournament,
            );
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
            const snapshot = prior.get(item.id)?.winnerSnapshot;
            if (
              item.winnerSnapshot &&
              snapshot &&
              sameFetchedValue(item.winnerSnapshot, snapshot)
            ) {
              const expiresAt = winnerDeadline(item.winnerSnapshot);
              if (expiresAt) winnerDeadlines.set(snapshot, expiresAt);
              return { ...item, winnerSnapshot: snapshot };
            }
            if (item.winnerSnapshot || item.status !== "finished") return item;
            // 同率の行順は公開IDの編集で変わるため、枠付き応答の行と結び付けられません。
            if (item.winners.length > 1) return item;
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
          return keepFetchedValue(previous, {
            game,
            tournaments,
            nextCursor,
            loaded: true,
            pending: null,
            error: null,
            recheckWinners,
          });
        });
      } catch {
        if (!controller.signal.aborted) {
          nextFrameCheck.current = 0;
          const keepWinners = pending.source === "auto" && pending.returning;
          setPage((previous) => {
            if (keepWinners && previous.loaded) return previous;
            return keepFetchedValue(previous, {
              ...(previous.game === game ? previous : emptyPage(game)),
              pending: null,
              error: "大会一覧を取得できませんでした。",
              tournaments: previous.tournaments.map(withoutWinnerFrame),
            });
          });
        }
      } finally {
        if (request.current?.controller === controller) request.current = null;
      }
    },
    [game, setPage],
  );

  useEffect(() => {
    nextFrameCheck.current = 0;
    pageCount.current = 1;
    consumedCursors.current = new Set();
    pagesWithTies.current = new Set();
    const timeout = window.setTimeout(() => void refresh(), 0);
    const interval = window.setInterval(() => void refresh(), 5000);
    const pause = () => {
      request.current?.controller.abort();
      request.current = null;
    };
    const invalidate = () => {
      pause();
      setPage((previous) => expireWinnerFrames(previous, Infinity, null));
      nextFrameCheck.current = 0;
    };
    const reset = () => {
      invalidate();
      void refresh();
    };
    const onReturn = () => {
      if (document.visibilityState !== "visible") {
        pause();
        setPage((previous) => (previous.pending ? { ...previous, pending: null } : previous));
        return;
      }
      if (navigator.onLine === false) return;
      const now = Date.now();
      setPage((previous) => expireWinnerFrames(previous, now));
      if (!request.current?.returning) nextFrameCheck.current = 0;
      void refresh(false, true);
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) reset();
    };
    const frameChange = (event: Event) => {
      savingFrame.current = (event as CustomEvent<boolean>).detail === true;
      reset();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    window.addEventListener("pagehide", invalidate);
    window.addEventListener("pageshow", restore);
    window.addEventListener("online", reset);
    window.addEventListener("offline", reset);
    window.addEventListener("avatarframechange", frameChange);
    return () => {
      pause();
      window.clearTimeout(timeout);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("pagehide", invalidate);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("online", reset);
      window.removeEventListener("offline", reset);
      window.removeEventListener("avatarframechange", frameChange);
    };
  }, [refresh, setPage]);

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
      currentPage.pending ||
      (request.current && request.current.source !== "auto") ||
      document.visibilityState !== "visible" ||
      navigator.onLine === false
    )
      return;
    request.current?.controller.abort();
    const controller = new AbortController();
    request.current = { controller, source: "more" };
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
              ...data.tournaments.map((item) =>
                readFrames ? withWinnerSnapshot(item, expiresAt) : item,
              ),
            ].map((tournament) => [tournament.id, tournament]),
          ).values(),
        ],
        nextCursor: data.nextCursor,
        loaded: true,
        pending: null,
        error: null,
        recheckWinners: false,
      }));
    } catch {
      if (!controller.signal.aborted)
        setPage((previous) => ({
          ...previous,
          pending: null,
          error: "続きの大会一覧を取得できませんでした。",
          tournaments: previous.tournaments.map(withoutWinnerFrame),
        }));
    } finally {
      if (request.current?.controller === controller) request.current = null;
    }
  }
  return { ...currentPage, refresh: () => refresh(true), more };
}
