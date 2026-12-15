import { readTournamentList } from "./tournamentApi.ts";
import {
  avatarFrameMaxAgeMs,
  avatarFrameRefreshMs,
  tiedWinnerAvatarFrames,
  type TournamentListItem,
} from "@tetraboard/protocol";
import type { GameId } from "@tetraboard/protocol/games";
import { sameFetchedValue } from "#lib/client/fetchStore.ts";
function keepFetchedValue(previous: Page, next: Page) {
  return sameFetchedValue(previous, next) ? previous : next;
}

type Game = GameId | "all";
type WinnerSnapshot = { winners: TournamentListItem["winners"] };
export type TimedTournament = TournamentListItem & { winnerSnapshot?: WinnerSnapshot };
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
export function emptyPage(game: Game): Page {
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

export function watchTournamentList(game: Game, update: (page: Page) => void) {
  let currentPage = emptyPage(game);
  let savingFrame = false;
  let nextFrameCheck = 0;
  let request: ListRequest | null = null;
  let pageCount = 1;
  let consumedCursors = new Set<string>();
  let pagesWithTies = new Set<string | undefined>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let recheck: ReturnType<typeof setTimeout> | undefined;
  function setPage(change: (previous: Page) => Page) {
    const next = change(currentPage);
    if (next === currentPage) return;
    currentPage = next;
    update(next);
    schedule();
    clearTimeout(recheck);
    if (next.recheckWinners)
      recheck = setTimeout(() => {
        nextFrameCheck = 0;
        void refresh();
      }, 0);
  }
  function schedule() {
    clearTimeout(timer);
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
  async function refresh(manual = false, returning = false) {
    if (document.visibilityState !== "visible" || navigator.onLine === false) return;
    if (manual && request?.source === "more") return;
    setPage((previous) => {
      const current = previous.game === game ? previous : emptyPage(game);
      return manual && current.pending !== "refresh" ? { ...current, pending: "refresh" } : current;
    });
    if (request) {
      if (manual) request.source = "refresh";
      if (returning && request.source === "auto") request.returning = true;
      return;
    }
    const controller = new AbortController();
    const pending: ListRequest = { controller, source: manual ? "refresh" : "auto", returning };
    request = pending;
    const startedAt = Date.now();
    const readFrames = !savingFrame && startedAt >= nextFrameCheck;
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
          : !savingFrame && pagesWithTies.has(cursor)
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
      } while (cursor && loadedPages < pageCount);
      pageCount = loadedPages;
      consumedCursors = seenCursors;
      pagesWithTies = nextPagesWithTies;
      if (readFrames) nextFrameCheck = startedAt + avatarFrameRefreshMs;
      setPage((previous) => {
        const prior = new Map(previous.tournaments.map((item) => [item.id, item]));
        let recheckWinners = false;
        const tournaments = [...collected.values()].map((item) => {
          const snapshot = prior.get(item.id)?.winnerSnapshot;
          if (item.winnerSnapshot && snapshot && sameFetchedValue(item.winnerSnapshot, snapshot)) {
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
          recheckWinners ||= Boolean(previous.loaded && !savingFrame && item.winners.length);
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
        nextFrameCheck = 0;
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
      if (request?.controller === controller) request = null;
    }
  }
  function start() {
    const timeout = window.setTimeout(() => void refresh(), 0);
    const interval = window.setInterval(() => void refresh(), 5000);
    const pause = () => {
      request?.controller.abort();
      request = null;
    };
    const invalidate = () => {
      pause();
      setPage((previous) => expireWinnerFrames(previous, Infinity, null));
      nextFrameCheck = 0;
    };
    const reset = () => {
      invalidate();
      void refresh();
    };
    // 隠れたときは通信だけを止め、確認済みの優勝者の表示は期限まで残します。
    const onReturn = () => {
      const now = document.visibilityState === "visible" ? Date.now() : 0;
      if (!now) pause();
      setPage((previous) => expireWinnerFrames(previous, now, now ? previous.pending : null));
      nextFrameCheck = 0;
      void refresh(false, true);
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) reset();
    };
    const frameChange = (event: Event) => {
      savingFrame = (event as CustomEvent<boolean>).detail === true;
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
  }
  async function more() {
    const cursor = currentPage.nextCursor;
    if (
      !cursor ||
      currentPage.pending ||
      (request && request.source !== "auto") ||
      document.visibilityState !== "visible" ||
      navigator.onLine === false
    )
      return;
    request?.controller.abort();
    const controller = new AbortController();
    request = { controller, source: "more" };
    setPage((previous) => ({ ...previous, pending: "more" }));
    try {
      const expiresAt = Date.now() + avatarFrameMaxAgeMs;
      const readFrames = !savingFrame;
      const data = await readTournamentList(
        game,
        cursor,
        controller.signal,
        readFrames ? "1" : undefined,
      );
      if (controller.signal.aborted) return;
      const seenCursors = new Set([...consumedCursors, cursor]);
      checkPage(game, data.tournaments, data.nextCursor, seenCursors);
      consumedCursors = seenCursors;
      if (data.tournaments.some((tournament) => tournament.winners.length > 1))
        pagesWithTies.add(cursor);
      pageCount++;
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
      if (request?.controller === controller) request = null;
    }
  }
  const stop = start();
  return {
    refresh: () => refresh(true),
    more,
    stop() {
      stop();
      clearTimeout(timer);
      clearTimeout(recheck);
    },
  };
}
