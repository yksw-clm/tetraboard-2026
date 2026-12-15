import type { RoomMode } from "@tetraboard/protocol";
import type { GameId } from "@tetraboard/protocol/games";
import {
  localCpuMaxDurationMs,
  localCpuMaxMoveCount,
  type FunnelEventInput,
  type LocalCpuMatchEntry,
} from "@tetraboard/protocol/funnel-events";
import { createUuid } from "../client/createUuid.ts";
import { sendFunnelEvent } from "../client/funnelEvents.ts";
import type { CpuActionRequest } from "./cpuActionRequest.ts";
import { CpuChunkLoadError } from "./cpuClient.ts";
import { practiceStartedEvent } from "./practiceAnalytics.ts";
import { savePracticeOptions } from "./practicePreferences.ts";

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
  send: typeof sendFunnelEvent,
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
    send({
      ...fields,
      result: "completed",
      rank,
      reason: endReason(match),
    });
  } else if (abandonment) {
    report.ended = true;
    send({ ...fields, result: "abandoned", reason: abandonment, rank: null });
  }
}

type SessionOptions = {
  resume: boolean;
  entry?: "direct" | "lobby";
  level?: CpuLevel;
  mode?: RoomMode;
  play?: (sounds: ("put" | "end" | "start")[]) => void;
  send?: typeof sendFunnelEvent;
};

export class PracticeSession<Match extends MatchPosition, Action> {
  // Worker に渡す局面を Proxy で包まず、着手ごとに差し替えます。
  match = $state.raw<Match | null>(null);
  restoreFailed = $state(false);
  storageFailed = $state(false);
  cpuFailure = $state<"retry" | "reload" | null>(null);
  private leaving = $state(false);
  private report: { matchId: string; ended: boolean } | null = null;
  private readonly cpu: CpuClient<Match, Action>;
  private readonly progression: Progression<Match, Action>;
  private readonly storage: Storage<Match>;
  private readonly send: typeof sendFunnelEvent;
  private readonly play: SessionOptions["play"];
  private controller = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    {
      resume,
      entry = "direct",
      level = 1,
      mode = "singles",
      send = sendFunnelEvent,
      play,
    }: SessionOptions,
    progression: Progression<Match, Action>,
    storage: Storage<Match>,
    makeCpuClient: () => CpuClient<NoInfer<Match>, Action>,
  ) {
    this.progression = progression;
    this.storage = storage;
    this.send = send;
    this.play = play;
    this.cpu = makeCpuClient();
    const create = () => startMatch(progression.createPracticeMatch, level, mode, entry);
    if (!resume) {
      this.update(create());
      return;
    }
    const { signal } = this.controller;
    void storage.readPracticeMatch({ signal }).then(({ match, failed }) => {
      if (signal.aborted) return;
      if (match)
        this.report = {
          matchId: match.id,
          ended: match.endReported || match.state.status === "finished",
        };
      this.restoreFailed = failed;
      this.update(match ?? create());
    });
  }

  get finishing() {
    return this.match?.state.status === "playing" && this.progression.selfRank(this.match) !== null;
  }

  get canPlay() {
    return (
      !this.leaving &&
      !this.finishing &&
      this.match !== null &&
      this.progression.getTurn(this.match) === this.match.humanSide
    );
  }

  private cancel() {
    this.controller.abort();
    clearTimeout(this.timer);
  }

  dispose() {
    this.cancel();
    this.cpu.dispose();
  }

  private update(match: Match) {
    this.match = match;
    if (this.report?.matchId !== match.id) {
      this.report = { matchId: match.id, ended: false };
      this.send(practiceStartedEvent(match));
    }
    reportMatchEnd(match, this.report, this.progression, this.send);
    this.storageFailed = !this.storage.savePracticeMatch({
      ...match,
      endReported: this.report.ended,
    });
    this.runCpu(match);
  }

  private runCpu(match: Match) {
    this.cancel();
    const turn = this.progression.getTurn(match);
    if (
      this.leaving ||
      match.state.status === "finished" ||
      (!this.finishing && (turn === null || turn === match.humanSide))
    )
      return;
    this.controller = new AbortController();
    const { signal } = this.controller;
    const deadline = performance.now() + cpuDelayMs;
    const fail = (error?: unknown) => {
      if (!signal.aborted)
        this.cpuFailure = error instanceof CpuChunkLoadError ? "reload" : "retry";
    };
    if (this.finishing && this.cpu.finishCpuMatch) {
      void this.cpu.finishCpuMatch(match, signal).then((next) => {
        if (signal.aborted) return;
        if (!next || next.state.status !== "finished") return fail();
        this.update(next);
        this.play?.(["end"]);
      }, fail);
      return;
    }
    void this.cpu
      .chooseCpuAction(
        {
          game: match.game,
          matchId: match.id,
          moveCount: this.progression.moveCount(match),
          state: match.state,
          level: match.level,
        },
        signal,
      )
      .then((action) => {
        if (signal.aborted) return;
        if (action === null) return fail();
        this.timer = setTimeout(
          () => {
            if (signal.aborted) return;
            const next = this.progression.applyCpuAction(match, action);
            if (next === match) return fail();
            this.place(next);
          },
          Math.max(0, Math.ceil(deadline - performance.now())),
        );
      }, fail);
  }

  private place(next: Match) {
    this.update(next);
    this.play?.(next.state.status === "finished" ? ["put", "end"] : ["put"]);
  }

  leave() {
    if (!this.match) return;
    reportMatchEnd(this.match, this.report, this.progression, this.send, "left");
    this.leaving = true;
    this.cancel();
    this.storage.clearPracticeMatch();
  }

  retryCpu() {
    this.cpuFailure = null;
    if (this.match) this.runCpu(this.match);
  }

  handleAction(action: Action) {
    if (!this.match || !this.canPlay) return false;
    const next = this.progression.applyHumanAction(this.match, action);
    if (next === this.match) return false;
    this.place(next);
    return true;
  }

  handleResignClick() {
    if (!this.match || !this.canPlay) return;
    const next = this.progression.resign(this.match);
    if (next === this.match) return;
    this.update(next);
    if (next.state.status === "finished") this.play?.(["end"]);
  }

  start(level: CpuLevel, mode: RoomMode, entry: "rematch" | "restart") {
    if (!this.match || this.leaving) return;
    reportMatchEnd(this.match, this.report, this.progression, this.send, "restart");
    savePracticeOptions(this.match.game, { level, mode });
    this.restoreFailed = false;
    this.cpuFailure = null;
    this.update(startMatch(this.progression.createPracticeMatch, level, mode, entry));
    this.play?.(["start"]);
  }
}
