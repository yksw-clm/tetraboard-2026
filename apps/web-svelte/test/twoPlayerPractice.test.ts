import { expect, test } from "bun:test";
import { createCpuClient } from "../src/lib/practice/cpuClient.ts";
import { getLegalMoves as getGomokuMoves } from "@tetraboard/gomoku";
import { gomokuRoomSchema, reversiRoomSchema } from "@tetraboard/protocol";
import { getLegalMoves as getReversiMoves } from "@tetraboard/reversi";
import type { CpuActionRequest, CpuActionResponse } from "../src/lib/practice/cpuActionRequest.ts";
import { handleCpuActionRequest as gomokuCpu } from "../src/lib/practice/gomokuCpuAction.ts";
import { createGomokuCpuClient } from "../src/lib/practice/gomokuCpuClient.ts";
import { practiceGames } from "../src/lib/practice/practiceGames.ts";
import { handleCpuActionRequest as reversiCpu } from "../src/lib/practice/reversiCpuAction.ts";
import { createReversiCpuClient } from "../src/lib/practice/reversiCpuClient.ts";

function seededRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const { gomoku, reversi } = practiceGames;
const startOptions = { newId: () => crypto.randomUUID(), startedAtMs: 123 };
type MatchPosition = {
  game: "gomoku" | "reversi";
  id: string;
  level: 1 | 2;
  humanSide: string;
  state: { turn: string | null; moveNumber: number };
};

function requestFor<Match extends MatchPosition>(
  match: Match,
  level = match.level,
): CpuActionRequest<Match["game"], Match["state"], 1 | 2> {
  return {
    game: match.game,
    matchId: match.id,
    moveCount: match.state.moveNumber,
    state: match.state,
    level,
  };
}

function playToEnd<Match extends MatchPosition, Action>(
  start: Match,
  progression: {
    applyHumanAction: (match: Match, action: Action) => Match;
    applyCpuAction: (match: Match, action: Action) => Match;
  },
  choose: (
    request: CpuActionRequest<Match["game"], Match["state"], 1 | 2>,
    random: () => number,
  ) => CpuActionResponse<Action>,
  legal: (state: Match["state"]) => Action[],
  random: () => number,
  limit: number,
) {
  let match = start;
  for (let step = 0; match.state.turn !== null && step < limit; step++) {
    const humanTurn = match.state.turn === match.humanSide;
    const request = requestFor(match, humanTurn ? 1 : match.level);
    const { matchId, moveCount, action } = choose(request, random);
    expect(matchId).toBe(match.id);
    expect(moveCount).toBe(match.state.moveNumber);
    if (!action) throw new Error("CPU が着手を返しませんでした。");
    expect(legal(match.state)).toContainEqual(action);
    const apply = humanTurn ? progression.applyHumanAction : progression.applyCpuAction;
    const next = apply(match, action);
    expect(next.state.moveNumber).toBe(moveCount + 1);
    match = next;
  }
  expect(match.state.turn).toBeNull();
  return match;
}

function place(position: { x: number; y: number }) {
  return { type: "placeStone" as const, position };
}

test.each([
  {
    level: 1 as const,
    seed: 3,
    winner: "black",
    stoneCounts: { black: 41, white: 23 },
    rank: 1,
    passes: 2,
  },
  {
    level: 2 as const,
    seed: 3,
    winner: "white",
    stoneCounts: { black: 13, white: 51 },
    rank: 2,
    passes: 1,
  },
  {
    level: 1 as const,
    seed: 29,
    winner: null,
    stoneCounts: { black: 32, white: 32 },
    rank: 1,
    passes: 0,
  },
])("リバーシ Lv$level seed $seed で合法手・パス・石数から終局を再現する", (sample) => {
  const random = seededRandom(sample.seed);
  const start = reversi.createPracticeMatch({ ...startOptions, level: sample.level, random });
  expect(reversiRoomSchema.parse(reversi.toRoomView(start)).status).toBe("playing");
  const match = playToEnd(
    start,
    reversi,
    reversiCpu,
    (s) => getReversiMoves(s).map(place),
    random,
    60,
  );
  expect(match.state.result).toEqual({
    reason: "board_full",
    winner: sample.winner,
    stoneCounts: sample.stoneCounts,
  });
  expect(reversi.selfRank(match)).toBe(sample.rank);
  expect(reversi.endReason(match)).toBe("finished");
  const room = reversiRoomSchema.parse(reversi.toRoomView(match));
  expect(room.lastRound?.replay.steps.flatMap(({ passedColors }) => passedColors)).toHaveLength(
    sample.passes,
  );
  expect(room.lastRound?.replay.steps.at(-1)?.game).toEqual(room.lastRound?.game);
});

test.each([
  { level: 1 as const, seed: 2, moves: 137, winner: "black", rank: 1 },
  { level: 2 as const, seed: 1, moves: 10, winner: "white", rank: 2 },
])("五目並べ Lv$level の全手が禁手 ON で合法で、五連で終局する", (sample) => {
  const random = seededRandom(sample.seed);
  const start = gomoku.createPracticeMatch({ ...startOptions, level: sample.level, random });
  const open = gomokuRoomSchema.parse(gomoku.toRoomView(start));
  expect(open.settings.forbiddenRules).toBe(true);
  expect(open.game?.forbiddenRules).toBe(true);
  const match = playToEnd(
    start,
    gomoku,
    gomokuCpu,
    (s) => getGomokuMoves(s).map(place),
    random,
    225,
  );
  expect(gomoku.moveCount(match)).toBe(sample.moves);
  expect(match.state.result).toMatchObject({ reason: "five", winner: sample.winner });
  expect(gomoku.selfRank(match)).toBe(sample.rank);
  const room = gomokuRoomSchema.parse(gomoku.toRoomView(match));
  expect(room.lastRound?.game.result.winningLines[0]).toHaveLength(5);
  expect(room.lastRound?.replay.steps).toHaveLength(sample.moves);
  expect(room.lastRound?.replay.steps.at(-1)?.game).toEqual(room.lastRound?.game);
});

test("五目並べは黒の長連を拒否し、五連のない満盤は引き分けになる", () => {
  const start = gomoku.createPracticeMatch({ ...startOptions, random: () => 0.99 });
  const board = start.state.board.map((row) => [...row]);
  for (const x of [0, 1, 2, 4, 5]) board[0]![x] = "black";
  const withOverline = { ...start, state: { ...start.state, board } };
  expect(gomoku.applyHumanAction(withOverline, place({ x: 3, y: 0 }))).toBe(withOverline);

  const spots = {
    black: [] as { x: number; y: number }[],
    white: [] as { x: number; y: number }[],
  };
  for (let y = 0; y < 15; y++) {
    for (let x = 0; x < 15; x++) spots[(x + 2 * y) % 4 < 2 ? "black" : "white"].push({ x, y });
  }
  let match = start;
  for (let step = 0; step < 225 && match.state.turn; step++) {
    const turn: "black" | "white" = match.state.turn;
    const position = spots[turn].shift();
    if (!position) throw new Error("手番の色に空点がありません。");
    const apply = turn === match.humanSide ? gomoku.applyHumanAction : gomoku.applyCpuAction;
    match = apply(match, place(position));
    expect(gomoku.moveCount(match)).toBe(step + 1);
  }
  expect(match.state.result).toMatchObject({
    reason: "board_full",
    winner: null,
    winningLines: [],
  });
  expect(gomoku.selfRank(match)).toBe(1);
  expect(gomoku.endReason(match)).toBe("finished");
  expect(gomokuRoomSchema.parse(gomoku.toRoomView(match)).lastRound?.game.result.winner).toBeNull();
});

test("2ゲームとも手番にだけ投了でき、終局表示でCPUの勝ちを確認できる", () => {
  const firstSeat = { ...startOptions, random: () => 0.99 };
  const secondSeat = { ...startOptions, random: () => 0 };
  const reversiStart = reversi.createPracticeMatch(firstSeat);
  const gomokuStart = gomoku.createPracticeMatch(firstSeat);
  const reversiFinished = reversi.resign(reversiStart);
  const gomokuFinished = gomoku.resign(gomokuStart);

  expect(
    reversiRoomSchema.parse(reversi.toRoomView(reversiFinished)).lastRound?.game.result.winner,
  ).toBe("white");
  expect(
    gomokuRoomSchema.parse(gomoku.toRoomView(gomokuFinished)).lastRound?.game.result.winner,
  ).toBe("white");
  expect([reversi.endReason(reversiFinished), gomoku.endReason(gomokuFinished)]).toEqual([
    "resigned",
    "resigned",
  ]);
  const waiting = reversi.createPracticeMatch(secondSeat);
  expect(waiting.humanSide).toBe("white");
  expect(reversi.resign(waiting)).toBe(waiting);
});

test("2ゲームの専用Workerが局IDと手数に対応する合法手を返す", async () => {
  const options = { ...startOptions, random: () => 0, level: 2 as const };
  const reversiStart = reversi.createPracticeMatch(options);
  const gomokuStart = gomoku.createPracticeMatch(options);
  function rejectFallback() {
    return Promise.reject(new Error("専用 Worker からの応答が必要です。"));
  }
  const reversiClient = createReversiCpuClient(rejectFallback);
  const gomokuClient = createGomokuCpuClient(rejectFallback);
  try {
    const [reversiAction, gomokuAction] = await Promise.all([
      reversiClient.chooseCpuAction(requestFor(reversiStart)),
      gomokuClient.chooseCpuAction(requestFor(gomokuStart)),
    ]);
    if (!reversiAction || !gomokuAction)
      throw new Error("Worker が初期局面の着手を返しませんでした。");
    expect(getReversiMoves(reversiStart.state).map(place)).toContainEqual(reversiAction);
    expect(getGomokuMoves(gomokuStart.state).map(place)).toContainEqual(gomokuAction);
  } finally {
    reversiClient.dispose();
    gomokuClient.dispose();
  }
});

test("Worker を作れないときは各ゲームの CPU を読み込んで合法手を返す", async () => {
  function unavailable(): never {
    throw new Error("Worker unavailable");
  }
  const options = { ...startOptions, random: () => 0 };
  const gomokuStart = gomoku.createPracticeMatch(options);
  const reversiStart = reversi.createPracticeMatch(options);
  const gomokuClient = createCpuClient(
    unavailable,
    () => import("../src/lib/practice/gomokuCpuAction.ts"),
  );
  const reversiClient = createCpuClient(
    unavailable,
    () => import("../src/lib/practice/reversiCpuAction.ts"),
  );
  const gomokuAction = await gomokuClient.chooseCpuAction(requestFor(gomokuStart));
  const reversiAction = await reversiClient.chooseCpuAction(requestFor(reversiStart));
  if (!gomokuAction || !reversiAction) throw new Error("CPU が着手を返しませんでした。");
  expect(getGomokuMoves(gomokuStart.state).map(place)).toContainEqual(gomokuAction);
  expect(getReversiMoves(reversiStart.state).map(place)).toContainEqual(reversiAction);
});

test("Worker の中断後も次の局面を要求できる", async () => {
  const client = createReversiCpuClient();
  const controller = new AbortController();
  const match = reversi.createPracticeMatch({ ...startOptions, random: () => 0 });
  try {
    const pending = client.chooseCpuAction(requestFor(match), controller.signal);
    controller.abort();
    expect(await pending).toBeNull();
    const action = await client.chooseCpuAction(requestFor(match));
    if (!action) throw new Error("CPU が着手を返しませんでした。");
    expect(getReversiMoves(match.state).map(place)).toContainEqual(action);
  } finally {
    client.dispose();
  }
});
