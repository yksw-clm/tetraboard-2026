import { expect, test } from "bun:test";
import { getLegalMoves as getGomokuMoves } from "@tetraboard/gomoku";
import { gomokuRoomSchema, reversiRoomSchema, shogiRoomSchema } from "@tetraboard/protocol";
import { getLegalMoves as getReversiMoves } from "@tetraboard/reversi";
import { getLegalActions, getCheckState, positionKey, type Cell } from "@tetraboard/shogi";
import { seededRandom } from "../../../packages/four-shogi/bench/measurement";
import type {
  CpuActionRequest,
  CpuActionResponse,
} from "../src/features/practice/cpuActionRequest";
import { handleCpuActionRequest as gomokuCpu } from "../src/features/practice/gomokuCpuAction";
import { createGomokuCpuClient } from "../src/features/practice/gomokuCpuClient";
import { practiceGames } from "../src/features/practice/practiceGames";
import { handleCpuActionRequest as reversiCpu } from "../src/features/practice/reversiCpuAction";
import { createReversiCpuClient } from "../src/features/practice/reversiCpuClient";
import { handleCpuActionRequest as shogiCpu } from "../src/features/practice/shogiCpuAction";
import { createShogiCpuClient } from "../src/features/practice/shogiCpuClient";

const { gomoku, reversi, shogi } = practiceGames;
const startOptions = { newId: () => crypto.randomUUID(), startedAtMs: 123 };
type MatchPosition = {
  game: "gomoku" | "reversi" | "shogi";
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
  for (const x of [0, 1, 2, 4, 5]) board[0][x] = "black";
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
    const turn = match.state.turn;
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

test.each([
  { level: 1 as const, seed: 1, moves: 353, winner: "south", rank: 1, reason: "finished" },
  { level: 2 as const, seed: 2, moves: 36, winner: "north", rank: 2, reason: "checkmate" },
])("将棋 Lv$level の全手が合法で、詰みで終局する", (sample) => {
  const random = seededRandom(sample.seed);
  const start = shogi.createPracticeMatch({ ...startOptions, level: sample.level, random });
  const open = shogiRoomSchema.parse(shogi.toRoomView(start));
  expect(open.status).toBe("playing");
  expect(open.legalActions).toEqual(getLegalActions(start.state));
  expect(open.checkState).toEqual(getCheckState(start.state));
  expect(open.game).not.toHaveProperty("repetitions");
  // Lv2 は既存エンジンの固定予算（最大512回の着手評価）で実行します。
  const match = playToEnd(start, shogi, shogiCpu, getLegalActions, random, 500);
  const expected = { reason: "checkmate" as const, winner: sample.winner };
  expect(shogi.moveCount(match)).toBe(sample.moves);
  expect(match.state.result).toEqual(expected);
  expect(shogi.selfRank(match)).toBe(sample.rank);
  expect(shogi.endReason(match)).toBe(sample.reason);
  const room = shogiRoomSchema.parse(shogi.toRoomView(match));
  expect(room.lastRound?.eventCount).toBe(sample.moves);
  expect(room.lastRound?.game.result).toEqual(expected);
});

test("将棋は両者の着手履歴を使って4回目の同一局面を引き分けにする", () => {
  const start = shogi.createPracticeMatch({ ...startOptions, random: () => 0.99 });
  const key = positionKey(start.state);
  const moveGold = (from: number, to: number) =>
    ({ type: "movePiece", from: { x: 3, y: from }, to: { x: 3, y: to }, promote: false }) as const;
  let match = start;
  for (let repeat = 0; repeat < 3; repeat++) {
    expect(match.state.repetitions[key]?.count).toBe(repeat + 1);
    match = shogi.applyHumanAction(match, moveGold(8, 7));
    match = shogi.applyCpuAction(match, moveGold(0, 1));
    match = shogi.applyHumanAction(match, moveGold(7, 8));
    if (repeat === 2) {
      const { repetitions } = match.state;
      const sparse = { ...match, state: { ...match.state, repetitions: {} } };
      const finished = shogi.applyCpuAction(sparse, moveGold(1, 0), (key) => repetitions[key]);
      expect(finished.state.result).toEqual({ reason: "repetition", winner: null });
    }
    match = shogi.applyCpuAction(match, moveGold(1, 0));
  }
  expect(shogi.moveCount(match)).toBe(12);
  expect(match.state.repetitions[key]?.count).toBe(4);
  expect(match.state.result).toEqual({ reason: "repetition", winner: null });
  expect(shogi.selfRank(match)).toBe(1);
  expect(shogiRoomSchema.parse(shogi.toRoomView(match)).lastRound?.game.result).toEqual({
    reason: "repetition",
    winner: null,
  });
});

test("将棋の入玉宣言は盤面の点数で裁定し、着手数を増やさない", () => {
  const start = shogi.createPracticeMatch({ ...startOptions, random: () => 0.99 });
  const board: Cell[][] = Array.from({ length: 9 }, () => Array<Cell>(9).fill(null));
  board[1][4] = { id: 1, kind: "king", side: "south", promoted: false };
  board[8][8] = { id: 2, kind: "king", side: "north", promoted: false };
  for (let n = 0; n < 10; n++) {
    board[Math.floor(n / 9)][n % 9] = { id: n + 3, kind: "gold", side: "south", promoted: false };
  }
  for (const [pawn, winner] of [
    [21, "south"],
    [14, null],
  ] as const) {
    const hands = { ...start.state.hands, south: { ...start.state.hands.south, pawn } };
    const ready = { ...start, state: { ...start.state, board, hands } };
    const declared = shogi.applyHumanAction(ready, { type: "declaration" });
    expect(declared.state.result).toEqual({ winner, reason: "declaration" });
    expect(declared.events).toEqual([{ type: "declaration", side: "south" }]);
    expect(shogi.moveCount(declared)).toBe(0);
    expect(shogi.selfRank(declared)).toBe(1);
    if (winner) {
      const cpu = { ...ready, humanSide: "north" as const };
      const response = shogiCpu(requestFor(cpu), () => 0);
      expect(response.action).toEqual({ type: "declaration" });
    }
  }
});

test("3ゲームとも手番にだけ投了でき、終局表示でCPUの勝ちを確認できる", () => {
  const firstSeat = { ...startOptions, random: () => 0.99 };
  const secondSeat = { ...startOptions, random: () => 0 };
  const shogiStart = shogi.createPracticeMatch(firstSeat);
  const reversiStart = reversi.createPracticeMatch(firstSeat);
  const gomokuStart = gomoku.createPracticeMatch(firstSeat);
  const shogiFinished = shogi.resign(shogiStart);
  const reversiFinished = reversi.resign(reversiStart);
  const gomokuFinished = gomoku.resign(gomokuStart);
  expect(shogiRoomSchema.parse(shogi.toRoomView(shogiFinished)).lastRound?.game.result.winner).toBe(
    "north",
  );
  expect(
    reversiRoomSchema.parse(reversi.toRoomView(reversiFinished)).lastRound?.game.result.winner,
  ).toBe("white");
  expect(
    gomokuRoomSchema.parse(gomoku.toRoomView(gomokuFinished)).lastRound?.game.result.winner,
  ).toBe("white");
  expect([
    shogi.endReason(shogiFinished),
    reversi.endReason(reversiFinished),
    gomoku.endReason(gomokuFinished),
  ]).toEqual(["resigned", "resigned", "resigned"]);
  const waiting = reversi.createPracticeMatch(secondSeat);
  expect(waiting.humanSide).toBe("white");
  expect(reversi.resign(waiting)).toBe(waiting);
});

test("3ゲームの専用Workerが局IDと手数に対応する合法手を返す", async () => {
  const options = { ...startOptions, random: () => 0, level: 2 as const };
  const shogiStart = shogi.createPracticeMatch(options);
  const reversiStart = reversi.createPracticeMatch(options);
  const gomokuStart = gomoku.createPracticeMatch(options);
  function rejectFallback() {
    return Promise.reject(new Error("専用 Worker からの応答が必要です。"));
  }
  const shogiClient = createShogiCpuClient(rejectFallback);
  const reversiClient = createReversiCpuClient(rejectFallback);
  const gomokuClient = createGomokuCpuClient(rejectFallback);
  try {
    const [shogiAction, reversiAction, gomokuAction] = await Promise.all([
      shogiClient.chooseCpuAction(requestFor(shogiStart)),
      reversiClient.chooseCpuAction(requestFor(reversiStart)),
      gomokuClient.chooseCpuAction(requestFor(gomokuStart)),
    ]);
    if (!shogiAction || shogiAction.type === "declaration" || !reversiAction || !gomokuAction)
      throw new Error("Worker が初期局面の着手を返しませんでした。");
    expect(getLegalActions(shogiStart.state)).toContainEqual(shogiAction);
    expect(getReversiMoves(reversiStart.state).map(place)).toContainEqual(reversiAction);
    expect(getGomokuMoves(gomokuStart.state).map(place)).toContainEqual(gomokuAction);
  } finally {
    shogiClient.dispose();
    reversiClient.dispose();
    gomokuClient.dispose();
  }
});
