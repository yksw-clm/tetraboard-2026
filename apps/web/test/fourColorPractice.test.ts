import { expect, test } from "bun:test";
import { getLegalMoves as reversiLegalMoves } from "@tetraboard/four-reversi";
import { getLegalMoves as gomokuLegalMoves } from "@tetraboard/four-gomoku";
import { fourGomokuRoomSchema, fourReversiRoomSchema } from "@tetraboard/protocol";
import { seededRandom } from "../../../packages/four-shogi/bench/measurement";
import { handleCpuRequest as gomokuCpu } from "../src/features/practice/fourGomokuCpuAction";
import { createFourGomokuCpuClient } from "../src/features/practice/fourGomokuCpuClient";
import { handleCpuRequest as reversiCpu } from "../src/features/practice/fourReversiCpuAction";
import { createFourReversiCpuClient } from "../src/features/practice/fourReversiCpuClient";
import { practiceGames } from "../src/features/practice/practiceGames";

const reversi = practiceGames["four-reversi"];
const gomoku = practiceGames["four-gomoku"];

function options(level: 1 | 2 = 2) {
  let id = 0;
  return {
    level,
    random: () => 0.99,
    newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}`,
    startedAtMs: 123,
  };
}

function finishRequest<Game extends "four-reversi" | "four-gomoku", State>(match: {
  game: Game;
  id: string;
  humanSide: "black" | "white" | "red" | "blue";
  state: State & { moveNumber: number };
}) {
  return {
    finish: true as const,
    game: match.game,
    matchId: match.id,
    moveCount: match.state.moveNumber,
    state: match.state,
    humanSide: match.humanSide,
  };
}

const place = (x: number, y: number) => ({ type: "placeStone" as const, position: { x, y } });

test("四人リバーシは投了後に残り56手をLv1で進め、満盤の石数・同順位を記録する", () => {
  const initial = reversi.createPracticeMatch(options());
  const before = fourReversiRoomSchema.parse(reversi.toRoomView(initial));
  expect(before.status).toBe("playing");
  expect(new Set(before.players.map(({ id }) => id)).size).toBe(4);
  expect(before.players[0]).toMatchObject({ color: "black", kind: "human" });
  expect(reversi.applyHumanAction(initial, place(0, 0))).toBe(initial);
  expect(reversi.selfRank(initial)).toBeNull();
  expect(reversiCpu(finishRequest(initial))).toHaveProperty("finished", null);

  const resigned = reversi.resign(initial);
  expect(resigned.state.status).toBe("playing");
  expect(reversi.selfRank(resigned)).toBe(4);
  expect(reversi.endReason(resigned)).toBe("resigned");
  const response = reversiCpu(finishRequest(resigned), seededRandom(11));
  if (!("finished" in response) || !response.finished) throw new Error("Expected finished match");
  expect(response).toMatchObject({ matchId: initial.id, moveCount: 0 });
  const { state, events } = response.finished;
  expect(events).toHaveLength(56);
  expect(state.result).toEqual({
    mode: "singles",
    reason: "board_full",
    standings: [
      { color: "red", rank: 1, stoneCount: 24 },
      { color: "white", rank: 2, stoneCount: 20 },
      { color: "blue", rank: 2, stoneCount: 20 },
      { color: "black", rank: 4 },
    ],
  });
  const room = fourReversiRoomSchema.parse(
    reversi.toRoomView({ ...resigned, state, events: [...resigned.events, ...events] }),
  );
  expect(room.lastRound?.replay?.steps).toHaveLength(57);
  expect(room.lastRound?.replay?.steps.at(-1)?.game).toEqual(state);
});

test("四人五目並べは投了後に上限の225手で満盤になり、既確定順位と同順位を保存する", () => {
  const initial = gomoku.createPracticeMatch(options());
  const resigned = gomoku.resign(initial);
  expect(gomoku.selfRank(resigned)).toBe(4);
  expect(gomoku.endReason(resigned)).toBe("resigned");
  const playing = fourGomokuRoomSchema.parse(gomoku.toRoomView(resigned));
  expect(playing.eliminations).toEqual([{ color: "black", reason: "resigned" }]);

  const response = gomokuCpu(finishRequest(resigned), seededRandom(29));
  if (!("finished" in response) || !response.finished) throw new Error("Expected finished match");
  const { state, events } = response.finished;
  expect(events).toHaveLength(225);
  expect(state.result).toEqual({
    mode: "singles",
    reason: "board_full",
    standings: [
      { color: "red", rank: 1, reason: "five" },
      { color: "white", rank: 2, reason: "board_full" },
      { color: "blue", rank: 2, reason: "board_full" },
      { color: "black", rank: 4, reason: "resigned" },
    ],
  });
  const room = fourGomokuRoomSchema.parse(
    gomoku.toRoomView({ ...resigned, state, events: [...resigned.events, ...events] }),
  );
  expect(room.lastRound?.replay.steps).toHaveLength(226);
  expect(room.lastRound?.replay.steps.at(-1)?.game).toEqual(state);
});

test("四人五目並べは自分の五目完成で順位だけ確定し、残りのCPUが終局まで進める", () => {
  let match = gomoku.createPracticeMatch(options());
  for (let x = 0; x < 4; x++) {
    match = gomoku.applyHumanAction(match, place(x, 0));
    for (const y of [2, 4, 6]) match = gomoku.applyCpuAction(match, place(x * 2, y));
  }
  expect(gomoku.selfRank(match)).toBeNull();
  match = gomoku.applyHumanAction(match, place(4, 0));
  expect(match.state.status).toBe("playing");
  expect(gomoku.selfRank(match)).toBe(1);
  expect(gomoku.endReason(match)).toBe("finished");
  expect(gomoku.resign(match)).toBe(match);

  const response = gomokuCpu(finishRequest(match), seededRandom(1));
  if (!("finished" in response) || !response.finished) throw new Error("Expected finished match");
  const { state, events } = response.finished;
  expect(events.length).toBeGreaterThan(0);
  expect(events.every(({ color }) => color !== "black")).toBe(true);
  expect(state.result).toEqual({
    mode: "singles",
    reason: "ranked",
    standings: [
      { color: "black", rank: 1, reason: "five" },
      { color: "white", rank: 2, reason: "five" },
      { color: "blue", rank: 3, reason: "five" },
      { color: "red", rank: 4, reason: "last_player" },
    ],
  });
  const room = fourGomokuRoomSchema.parse(
    gomoku.toRoomView({ ...match, state, events: [...match.events, ...events] }),
  );
  expect(room.lastRound?.replay.steps.at(-1)?.game).toEqual(state);
});

test.each([1, 2] as const)("Lv%dの通常のCPU応答は合法手を返す", (level) => {
  const initial = reversi.createPracticeMatch(options(level));
  const reversiMatch = reversi.applyHumanAction(initial, {
    type: "placeStone",
    position: reversiLegalMoves(initial.state)[0],
  });
  const gomokuMatch = gomoku.applyHumanAction(
    gomoku.createPracticeMatch(options(level)),
    place(7, 7),
  );
  const reversiAction = reversiCpu(
    {
      game: reversiMatch.game,
      matchId: reversiMatch.id,
      moveCount: reversiMatch.state.moveNumber,
      state: reversiMatch.state,
      level,
    },
    seededRandom(1),
  );
  const gomokuAction = gomokuCpu(
    {
      game: gomokuMatch.game,
      matchId: gomokuMatch.id,
      moveCount: gomokuMatch.state.moveNumber,
      state: gomokuMatch.state,
      level,
    },
    seededRandom(1),
  );
  expect(reversiLegalMoves(reversiMatch.state)).toContainEqual(
    "action" in reversiAction && reversiAction.action?.position,
  );
  expect(gomokuLegalMoves(gomokuMatch.state)).toContainEqual(
    "action" in gomokuAction && gomokuAction.action?.position,
  );
});

test("専用Workerが終局まで進め、キャンセルした結果を捨てる", async () => {
  const reversiCpu = createFourReversiCpuClient();
  const gomokuCpu = createFourGomokuCpuClient();
  try {
    const reversiMatch = reversi.resign(reversi.createPracticeMatch(options()));
    const gomokuMatch = gomoku.resign(gomoku.createPracticeMatch(options()));
    const controller = new AbortController();
    const cancelled = gomokuCpu.finishCpuMatch(gomokuMatch, controller.signal);
    controller.abort();
    expect(await cancelled).toBeNull();
    const [reversiResult, gomokuResult] = await Promise.all([
      reversiCpu.finishCpuMatch(reversiMatch),
      gomokuCpu.finishCpuMatch(gomokuMatch),
    ]);
    if (!reversiResult || !gomokuResult) throw new Error("Expected Worker results");
    expect(fourReversiRoomSchema.parse(reversi.toRoomView(reversiResult)).status).toBe("waiting");
    expect(reversiResult?.events[0]).toEqual(reversiMatch.events[0]);
    expect(fourGomokuRoomSchema.parse(gomoku.toRoomView(gomokuResult)).status).toBe("waiting");
    expect(gomokuResult?.events[0]).toEqual(gomokuMatch.events[0]);
  } finally {
    reversiCpu.dispose();
    gomokuCpu.dispose();
  }
});

test("Workerを作れないときは残りの対局をメインスレッドで終局まで進める", async () => {
  const original = globalThis.Worker;
  globalThis.Worker = class {
    constructor() {
      throw new Error("Worker unavailable");
    }
  } as unknown as typeof Worker;
  const client = createFourReversiCpuClient();
  try {
    const match = reversi.resign(reversi.createPracticeMatch(options()));
    const finished = await client.finishCpuMatch(match);
    expect(finished?.state.status).toBe("finished");
    expect(reversi.selfRank(finished ?? match)).toBe(4);
  } finally {
    client.dispose();
    globalThis.Worker = original;
  }
});
