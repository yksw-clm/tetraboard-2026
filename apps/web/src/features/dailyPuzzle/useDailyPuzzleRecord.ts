import { useCallback, useEffect, useRef, useState } from "react";
import type {
  DailyPuzzleImportInput,
  DailyPuzzleRecord,
  DailyPuzzleResultInput,
} from "@tetraboard/protocol/daily-puzzles";
import { gameIds, type GameId } from "@tetraboard/protocol/games";
import { sendFunnelEvent } from "../../shared/funnelEvents";
import {
  fetchDailyPuzzle,
  importDailyPuzzleResults,
  type DailyPuzzleRound,
} from "./dailyPuzzleApi";
import {
  dailyPuzzleStorageKey,
  dailyPuzzleTabs,
  localDailyPuzzleRecord,
  readLocalProgress,
  roundResults,
  writeLocalProgress,
  type LocalProgress,
  type LocalResult,
  type RoundProgress,
} from "./dailyPuzzleRecord";

type ImportResult = DailyPuzzleImportInput["results"][number];
type PendingResult = { input: ImportResult; owner: string | null };
type GameResults = RoundProgress["results"];

function roundProgress(progress: LocalProgress, round: DailyPuzzleRound): RoundProgress {
  return progress[round.number] ?? { date: round.date, started: [], results: {} };
}

function pendingResults(progress: LocalProgress, account: string): PendingResult[] {
  const pending: PendingResult[] = [];
  for (const [number, day] of Object.entries(progress)) {
    if (!day) continue;
    const sources = [
      [null, day.results],
      [account, day.accountResults?.[account]],
    ] as const;
    for (const [owner, results] of sources) {
      for (const [game] of dailyPuzzleTabs) {
        const entry = results?.[game];
        if (entry && !entry.sentTo && (!entry.claimedBy || entry.claimedBy === account)) {
          const { result, finishedAtMs } = entry;
          pending.push({ owner, input: { number: Number(number), game, result, finishedAtMs } });
        }
      }
    }
  }
  return pending.sort((left, right) => left.input.finishedAtMs - right.input.finishedAtMs);
}

function mergeGameResults(memory: GameResults, stored: GameResults): GameResults {
  const results = { ...memory };
  for (const game of gameIds) {
    const existing = results[game];
    const incoming = stored[game];
    if (!incoming) continue;
    if (!existing || incoming.finishedAtMs < existing.finishedAtMs) results[game] = incoming;
    else if (incoming.finishedAtMs === existing.finishedAtMs) {
      results[game] = {
        ...incoming,
        sentTo: incoming.sentTo ?? existing.sentTo,
        claimedBy: incoming.claimedBy ?? existing.claimedBy,
      };
    }
  }
  return results;
}

function mergeLocalProgress(memory: LocalProgress, stored: LocalProgress): LocalProgress {
  const merged = { ...memory };
  for (const [value, saved] of Object.entries(stored)) {
    if (!saved) continue;
    const number = Number(value);
    const day = merged[number];
    if (!day) {
      merged[number] = saved;
      continue;
    }
    const accountResults = new Map(Object.entries(day.accountResults ?? {}));
    for (const [account, games] of Object.entries(saved.accountResults ?? {})) {
      accountResults.set(account, mergeGameResults(accountResults.get(account) ?? {}, games));
    }
    merged[number] = {
      ...saved,
      started: [...new Set([...day.started, ...saved.started])],
      results: mergeGameResults(day.results, saved.results),
      ...(accountResults.size > 0 ? { accountResults: Object.fromEntries(accountResults) } : {}),
    };
  }
  return merged;
}

function storeGameResult(
  day: RoundProgress,
  owner: string | null,
  game: GameId,
  entry: LocalResult,
) {
  return owner === null
    ? { ...day, results: { ...day.results, [game]: entry } }
    : {
        ...day,
        accountResults: {
          ...day.accountResults,
          [owner]: { ...day.accountResults?.[owner], [game]: entry },
        },
      };
}

function matchingResult(progress: LocalProgress, { owner, input }: PendingResult, account: string) {
  const day = progress[input.number];
  const result = (owner === null ? day?.results : day?.accountResults?.[owner])?.[input.game];
  return result &&
    result.finishedAtMs === input.finishedAtMs &&
    result.result === input.result &&
    (!result.claimedBy || result.claimedBy === account) &&
    (!result.sentTo || result.sentTo === account)
    ? result
    : undefined;
}

export function useDailyPuzzleRecord(
  round: DailyPuzzleRound,
  account: string | null,
  initialRecord: DailyPuzzleRecord | null,
) {
  const [{ progress, nowMs }, setView] = useState(() => ({
    progress: readLocalProgress(),
    nowMs: Date.now(),
  }));
  const current = useRef(progress);
  const [server, setServer] = useState(initialRecord);
  const [syncing, setSyncing] = useState(
    () => account !== null && pendingResults(progress, account).length > 0,
  );
  const submit = useRef<((entries: PendingResult[]) => void) | null>(null);

  const update = useCallback((mutate: (progress: LocalProgress) => LocalProgress) => {
    const latest = mergeLocalProgress(current.current, readLocalProgress());
    const next = mutate(latest);
    current.current = next;
    setView({ progress: next, nowMs: Date.now() });
    if (next !== latest) writeLocalProgress(next);
  }, []);

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === dailyPuzzleStorageKey) update((saved) => saved);
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [update]);

  useEffect(() => {
    if (account === null) return;
    const controller = new AbortController();
    const { signal } = controller;
    const accountId = account;

    function mark(entries: PendingResult[], confirmed: boolean) {
      if (signal.aborted) return;
      update((saved) => {
        const next = { ...saved };
        for (const entry of entries) {
          const {
            owner,
            input: { number, game, finishedAtMs, result },
          } = entry;
          const day = next[number];
          const stored = matchingResult(next, entry, accountId);
          if (!day || !stored) continue;
          if (confirmed) {
            next[number] = storeGameResult(day, owner, game, {
              result,
              finishedAtMs,
              sentTo: accountId,
            });
          } else if (owner === null) {
            // 送信は通ったので、読み直しに失敗しても別アカウントへの引き継ぎには使いません。
            next[number] = storeGameResult(day, owner, game, { ...stored, claimedBy: accountId });
          }
        }
        return next;
      });
    }

    let queue = Promise.resolve();
    let queued = 0;
    submit.current = (entries) => {
      if (entries.length === 0) return;
      queued++;
      setSyncing(true);
      queue = queue
        .then(async () => {
          const sent: PendingResult[] = [];
          for (let index = 0; index < entries.length; index += 600) {
            if (signal.aborted) return;
            const latest = mergeLocalProgress(current.current, readLocalProgress());
            const batch = entries.slice(index, index + 600).filter((entry) => {
              const result = matchingResult(latest, entry, accountId);
              return result && !result.sentTo;
            });
            if (batch.length === 0) continue;
            await importDailyPuzzleResults(
              batch.map(({ input }) => input),
              signal,
            );
            const deviceEntries = batch.filter(({ owner }) => owner === null);
            if (deviceEntries.length > 0) mark(deviceEntries, false);
            sent.push(...batch);
          }
          if (signal.aborted) return;
          const response = await fetchDailyPuzzle(String(round.number), signal);
          if (signal.aborted || !response?.record) return;
          const record = response.record;
          mark(
            sent.filter(
              ({ input }) =>
                input.number !== round.number ||
                record.results.some(({ game }) => game === input.game),
            ),
            true,
          );
          setServer(record);
        })
        .catch(() => {})
        .finally(() => {
          queued--;
          if (!signal.aborted && queued === 0) setSyncing(false);
        });
    };
    submit.current(pendingResults(current.current, accountId));
    return () => {
      submit.current = null;
      controller.abort();
    };
  }, [account, round.number, update]);

  const saved = roundProgress(progress, round);
  function shownResults(day: RoundProgress) {
    const local = roundResults(day, account, false);
    const results: Partial<Record<GameId, DailyPuzzleResultInput["result"]>> = {};
    for (const [game] of dailyPuzzleTabs) {
      const result =
        server?.results.find((entry) => entry.game === game)?.result ?? local[game]?.result;
      if (result) results[game] = result;
    }
    return results;
  }
  const results = shownResults(saved);

  function start(game: GameId) {
    let first = false;
    update((entries) => {
      const day = roundProgress(entries, round);
      if (day.started.includes(game) || shownResults(day)[game]) return entries;
      first = true;
      return { ...entries, [round.number]: { ...day, started: [...day.started, game] } };
    });
    if (first) sendFunnelEvent({ name: "daily_puzzle_started", number: round.number, game });
  }

  function finish(game: GameId, result: DailyPuzzleResultInput["result"]) {
    let savedResult: RoundProgress | undefined;
    const finishedAtMs = Date.now();
    update((entries) => {
      const day = roundProgress(entries, round);
      if (shownResults(day)[game]) return entries;
      savedResult = storeGameResult(day, account, game, { result, finishedAtMs });
      return { ...entries, [round.number]: savedResult };
    });
    if (!savedResult) return false;
    const allResults = shownResults(savedResult);
    const completed = Object.keys(allResults).length === dailyPuzzleTabs.length;
    if (completed) {
      sendFunnelEvent({
        name: "daily_puzzle_completed",
        number: round.number,
        clearedCount: Object.values(allResults).filter((value) => value === "cleared").length,
      });
    }
    if (account !== null) {
      submit.current?.([
        { owner: account, input: { number: round.number, game, result, finishedAtMs } },
      ]);
    }
    return completed;
  }

  function select(game: GameId) {
    update((entries) => ({
      ...entries,
      [round.number]: { ...roundProgress(entries, round), lastGame: game },
    }));
  }

  const local = localDailyPuzzleRecord(progress, round, nowMs, account);
  return {
    results,
    stats: syncing
      ? null
      : account !== null && server && pendingResults(progress, account).length === 0
        ? server
        : local,
    lastGame: saved.lastGame,
    start,
    finish,
    select,
  };
}
