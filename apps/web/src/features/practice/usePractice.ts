import type { RoomMode } from "@tetraboard/protocol";
import type { GameId } from "@tetraboard/protocol/games";
import {
  localCpuMaxDurationMs,
  localCpuMaxMoveCount,
  type FunnelEventInput,
  type LocalCpuMatchEntry,
} from "@tetraboard/protocol/funnel-events";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createUuid } from "../../shared/createUuid";
import { sendFunnelEvent } from "../../shared/funnelEvents";
import { roomSounds, useSoundEffects } from "../../shared/soundEffects";
import type { CpuActionRequest } from "./cpuActionRequest";
import { CpuChunkLoadError } from "./cpuClient";
import { practiceStartedEvent } from "./practiceAnalytics";
import { savePracticeOptions } from "./practicePreferences";
import type { PracticeViewProps } from "./practiceViews";

type CpuLevel = 1 | 2;
type MatchPosition = {
  id: string;
  game: GameId;
  humanSide: string;
  level: CpuLevel;
  mode: RoomMode;
  startedAtMs: number;
  entry: LocalCpuMatchEntry;
  endReported: boolean;
  state: { status: "playing" | "finished" };
};
type MatchEndReason = Extract<
  FunnelEventInput,
  { name: "local_cpu_match_ended"; result: "completed" }
>["reason"];
type Progression<Match, Action> = {
  createPracticeMatch: (options: {
    level: CpuLevel;
    mode: RoomMode;
    entry: LocalCpuMatchEntry;
    random: () => number;
    newId: () => string;
    startedAtMs: number;
  }) => Match;
  getTurn: (match: Match) => string | null;
  applyHumanAction: (match: Match, action: Action) => Match;
  applyCpuAction: (match: Match, action: Action) => Match;
  resign: (match: Match) => Match;
  moveCount: (match: Match) => number;
  selfRank: (match: Match) => number | null;
  endReason: (match: Match) => MatchEndReason;
};
type Storage<Match> = {
  readPracticeMatch: (options: {
    signal: AbortSignal;
  }) => Promise<{ match: Match | null; failed: boolean }>;
  savePracticeMatch: (match: Match) => boolean;
  clearPracticeMatch: () => void;
};
type CpuClient<Match extends MatchPosition, Action> = {
  chooseCpuAction: (
    request: CpuActionRequest<Match["game"], Match["state"], CpuLevel>,
    signal: AbortSignal,
  ) => Promise<Action | null>;
  finishCpuMatch?: (match: Match, signal: AbortSignal) => Promise<Match | null>;
  dispose: () => void;
};
const cpuDelayMs = 1000;

export type PracticeSession<Match extends MatchPosition, Action> = NonNullable<
  ReturnType<typeof usePractice<Match, Action>>
>;

function startMatch<Match>(
  createPracticeMatch: Progression<Match, never>["createPracticeMatch"],
  level: CpuLevel,
  mode: RoomMode,
  entry: LocalCpuMatchEntry,
) {
  return createPracticeMatch({
    level,
    mode,
    entry,
    random: Math.random,
    newId: createUuid,
    startedAtMs: Date.now(),
  });
}

function reportMatchEnd<Match extends MatchPosition>(
  match: Match,
  report: { matchId: string; ended: boolean } | null,
  {
    moveCount,
    selfRank,
    endReason,
  }: Pick<Progression<Match, never>, "moveCount" | "selfRank" | "endReason">,
  abandonment?: "left" | "restart",
): void {
  if (report?.matchId !== match.id || report.ended) return;
  const fields = {
    name: "local_cpu_match_ended",
    game: match.game,
    localMatchId: match.id,
    cpuLevel: match.level,
    moveCount: Math.min(localCpuMaxMoveCount, moveCount(match)),
    durationMs: Math.min(localCpuMaxDurationMs, Math.max(0, Date.now() - match.startedAtMs)),
  } as const;
  const rank = selfRank(match);
  if (rank !== null) {
    report.ended = true;
    sendFunnelEvent({
      ...fields,
      result: "completed",
      rank,
      reason: endReason(match),
    });
  } else if (abandonment) {
    report.ended = true;
    sendFunnelEvent({ ...fields, result: "abandoned", reason: abandonment, rank: null });
  }
}

export function usePractice<Match extends MatchPosition, Action>(
  { resume, entry = "direct", level = 1, mode = "singles" }: PracticeViewProps,
  progression: Progression<Match, Action>,
  { readPracticeMatch, savePracticeMatch, clearPracticeMatch }: Storage<Match>,
  makeCpuClient: () => CpuClient<NoInfer<Match>, Action>,
) {
  const {
    applyHumanAction,
    applyCpuAction,
    createPracticeMatch,
    getTurn,
    moveCount,
    resign,
    selfRank,
  } = progression;
  const [match, setMatch] = useState(() =>
    resume ? null : startMatch(createPracticeMatch, level, mode, entry),
  );
  const report = useRef<{ matchId: string; ended: boolean } | null>(null);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const [cpuFailure, setCpuFailure] = useState<"retry" | "reload" | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [cpu] = useState(makeCpuClient);
  useSoundEffects();
  useEffect(() => () => cpu.dispose(), [cpu]);

  useEffect(() => {
    if (!resume) return;
    const controller = new AbortController();
    void readPracticeMatch({ signal: controller.signal }).then(({ match, failed }) => {
      if (controller.signal.aborted) return;
      if (match) {
        report.current = {
          matchId: match.id,
          ended: match.endReported || match.state.status === "finished",
        };
      }
      setRestoreFailed(failed);
      setMatch(match ?? startMatch(createPracticeMatch, level, mode, entry));
    });
    return () => controller.abort();
  }, [createPracticeMatch, entry, level, mode, readPracticeMatch, resume]);

  useLayoutEffect(() => {
    if (!match || leaving) return;
    if (report.current?.matchId !== match.id) {
      report.current = { matchId: match.id, ended: false };
      sendFunnelEvent(practiceStartedEvent(match));
    }
    reportMatchEnd(match, report.current, progression);
    const saved = savePracticeMatch({ ...match, endReported: report.current.ended });
    let current = true;
    // 再読み込みに備えて保存は描画直後に済ませ、案内だけ後から更新します。
    queueMicrotask(() => {
      if (current) setStorageFailed(!saved);
    });
    return () => {
      current = false;
    };
  }, [leaving, match, progression, savePracticeMatch]);

  const finishing = Boolean(match && match.state.status === "playing" && selfRank(match) !== null);

  useEffect(() => {
    if (!match || leaving || match.state.status === "finished") return;
    const turn = getTurn(match);
    if (!finishing && (turn === null || turn === match.humanSide)) return;
    const controller = new AbortController();
    const deadline = performance.now() + cpuDelayMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function fail(error?: unknown) {
      if (!controller.signal.aborted)
        setCpuFailure(error instanceof CpuChunkLoadError ? "reload" : "retry");
    }
    if (finishing && cpu.finishCpuMatch) {
      void cpu.finishCpuMatch(match, controller.signal).then((next) => {
        if (controller.signal.aborted) return;
        if (!next || next.state.status !== "finished") return fail();
        setMatch((current) => (current === match ? next : current));
        roomSounds.play(["end"]);
      }, fail);
      return () => controller.abort();
    }
    void cpu
      .chooseCpuAction(
        {
          game: match.game,
          matchId: match.id,
          moveCount: moveCount(match),
          state: match.state,
          level: match.level,
        },
        controller.signal,
      )
      .then((action) => {
        if (controller.signal.aborted) return;
        // 進行層は合法手のない席を着手時に脱落させるため、ここで手がなければ再試行を案内します。
        if (action === null) return fail();
        timer = setTimeout(
          () => {
            if (controller.signal.aborted) return;
            const next = applyCpuAction(match, action);
            if (next === match) return fail();
            setMatch((current) => (current === match ? next : current));
            roomSounds.play(next.state.status === "finished" ? ["put", "end"] : ["put"]);
          },
          Math.max(0, Math.ceil(deadline - performance.now())),
        );
      }, fail);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [applyCpuAction, attempt, cpu, finishing, getTurn, leaving, match, moveCount]);

  if (!match) return null;
  const canPlay = !leaving && !finishing && getTurn(match) === match.humanSide;
  return {
    match,
    canPlay,
    finishing,
    restoreFailed,
    storageFailed,
    cpuFailure,
    leave() {
      reportMatchEnd(match, report.current, progression, "left");
      setLeaving(true);
      clearPracticeMatch();
    },
    retryCpu() {
      setCpuFailure(null);
      setAttempt((value) => value + 1);
    },
    handleAction(action: Action) {
      if (!canPlay) return false;
      const next = applyHumanAction(match, action);
      if (next === match) return false;
      setMatch(next);
      roomSounds.play(next.state.status === "finished" ? ["put", "end"] : ["put"]);
      return true;
    },
    handleResignClick() {
      if (!canPlay) return;
      const next = resign(match);
      if (next === match) return;
      setMatch(next);
      if (next.state.status === "finished") roomSounds.play(["end"]);
    },
    start(level: CpuLevel, mode: RoomMode, entry: "rematch" | "restart") {
      reportMatchEnd(match, report.current, progression, "restart");
      savePracticeOptions(match.game, { level, mode });
      setRestoreFailed(false);
      setCpuFailure(null);
      setMatch(startMatch(createPracticeMatch, level, mode, entry));
      roomSounds.play(["start"]);
    },
  };
}
