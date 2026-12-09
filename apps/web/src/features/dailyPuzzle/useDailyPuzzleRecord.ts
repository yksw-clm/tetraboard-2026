import { useCallback, useEffect, useRef, useState } from "react";
import type {
  DailyPuzzleImportInput,
  DailyPuzzleRecord,
  DailyPuzzleResultInput,
} from "@tetraboard/protocol/daily-puzzles";
import type { GameId } from "@tetraboard/protocol/games";
import { useAccount } from "../account/useAccount";
import { sendFunnelEvent } from "../../shared/funnelEvents";
import {
  fetchDailyPuzzle,
  importDailyPuzzleResults,
  postDailyPuzzleResult,
  type DailyPuzzleRound,
} from "./dailyPuzzleApi";
import {
  dailyPuzzleStorageKey,
  dailyPuzzleTabs,
  localDailyPuzzleRecord,
  readLocalProgress,
  writeLocalProgress,
  type LocalProgress,
  type RoundProgress,
} from "./dailyPuzzleRecord";

type ImportResult = DailyPuzzleImportInput["results"][number];
type AccountRecord = { account: string | null; record: DailyPuzzleRecord | null };

export function useDailyPuzzleAccount() {
  const { user, sessionViewerRef } = useAccount();
  return user && !user.isGuest ? (user.profileId ?? sessionViewerRef ?? user.username ?? "") : null;
}

function roundProgress(progress: LocalProgress, round: DailyPuzzleRound): RoundProgress {
  return progress[round.number] ?? { date: round.date, started: [], results: {} };
}

function unsentResults(progress: LocalProgress): ImportResult[] {
  return Object.entries(progress).flatMap(([value, saved]) =>
    dailyPuzzleTabs.flatMap(([game]) => {
      const entry = saved?.results[game];
      return entry && !entry.sent
        ? [{ number: Number(value), game, result: entry.result, finishedAtMs: entry.finishedAtMs }]
        : [];
    }),
  );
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
    const results = { ...day.results };
    for (const [game] of dailyPuzzleTabs) {
      const existing = results[game];
      const incoming = saved.results[game];
      if (incoming && (!existing || incoming.finishedAtMs <= existing.finishedAtMs)) {
        results[game] =
          incoming.finishedAtMs === existing?.finishedAtMs && existing.sent && !incoming.sent
            ? { ...incoming, sent: true }
            : incoming;
      }
    }
    merged[number] = {
      ...saved,
      started: [...new Set([...day.started, ...saved.started])],
      results,
    };
  }
  return merged;
}

export function useDailyPuzzleRecord(round: DailyPuzzleRound, initialRecord: AccountRecord) {
  const account = useDailyPuzzleAccount();
  const [{ progress, nowMs }, setView] = useState(() => ({
    progress: readLocalProgress(),
    nowMs: Date.now(),
  }));
  const current = useRef(progress);
  const [remote, setRemote] = useState(initialRecord);
  const submit = useRef<((result: ImportResult) => void) | null>(null);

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
    const applyRecord = (record: DailyPuzzleRecord | null) => {
      if (!signal.aborted) setRemote({ account, record });
    };
    const markSent = (sent: ImportResult[]) => {
      if (signal.aborted) return;
      update((saved) => {
        const next = { ...saved };
        for (const { number, game, finishedAtMs } of sent) {
          const day = next[number];
          const result = day?.results[game];
          if (day && result?.finishedAtMs === finishedAtMs) {
            next[number] = {
              ...day,
              results: { ...day.results, [game]: { ...result, sent: true } },
            };
          }
        }
        return next;
      });
    };

    async function restore() {
      const pending = unsentResults(current.current);
      if (pending.length === 0 && initialRecord.account === account && initialRecord.record) return;
      if (pending.length > 0) {
        for (let index = 0; index < pending.length; index += 600) {
          const batch = pending.slice(index, index + 600);
          await importDailyPuzzleResults(batch, signal);
          markSent(batch);
        }
      }
      applyRecord((await fetchDailyPuzzle(String(round.number), signal))?.record ?? null);
    }

    // 取り込みを先に済ませ、サーバー応答を送信順に反映します。
    let queue = restore().catch(() => {});
    submit.current = (entry) => {
      queue = queue
        .then(async () => {
          if (signal.aborted) return;
          const { game, result } = entry;
          const record = await postDailyPuzzleResult(round.number, { game, result }, signal);
          markSent([entry]);
          applyRecord(record);
        })
        .catch(() => {});
    };
    return () => {
      submit.current = null;
      controller.abort();
    };
  }, [account, initialRecord, round.number, update]);

  const saved = roundProgress(progress, round);
  const local = localDailyPuzzleRecord(progress, round, nowMs);
  const server = account !== null && remote.account === account ? remote.record : null;
  const results: Partial<Record<GameId, DailyPuzzleResultInput["result"]>> = Object.fromEntries(
    [...local.results, ...(server?.results ?? [])].map(({ game, result }) => [game, result]),
  );

  function start(game: GameId) {
    let first = false;
    update((entries) => {
      const day = roundProgress(entries, round);
      if (day.started.includes(game) || day.results[game]) return entries;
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
      if (day.results[game] || server?.results.some((entry) => entry.game === game)) return entries;
      savedResult = { ...day, results: { ...day.results, [game]: { result, finishedAtMs } } };
      return { ...entries, [round.number]: savedResult };
    });
    if (!savedResult) return false;
    const allResults = {
      ...Object.fromEntries(
        Object.entries(savedResult.results).map(([id, entry]) => [id, entry.result]),
      ),
      ...Object.fromEntries(server?.results.map((entry) => [entry.game, entry.result]) ?? []),
    };
    const completed = Object.keys(allResults).length === dailyPuzzleTabs.length;
    if (completed) {
      sendFunnelEvent({
        name: "daily_puzzle_completed",
        number: round.number,
        clearedCount: Object.values(allResults).filter((value) => value === "cleared").length,
      });
    }
    submit.current?.({ number: round.number, game, result, finishedAtMs });
    return completed;
  }

  function select(game: GameId) {
    update((entries) => ({
      ...entries,
      [round.number]: { ...roundProgress(entries, round), lastGame: game },
    }));
  }

  return {
    results,
    stats: server && !Object.values(saved.results).some(({ sent }) => !sent) ? server : local,
    lastGame: saved.lastGame,
    start,
    finish,
    select,
  };
}
