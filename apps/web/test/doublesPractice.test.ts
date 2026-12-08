import { expect, test } from "bun:test";
import { colors, countStones } from "@tetraboard/four-reversi";
import { sides } from "@tetraboard/four-shogi/game";
import { chooseCpuActionWithDiagnostics } from "@tetraboard/four-shogi/cpu";
import {
  fourGomokuRoomSchema,
  fourReversiRoomSchema,
  fourShogiRoomSchema,
} from "@tetraboard/protocol";
import { chooseCpuMoveWithDiagnostics } from "../../../packages/four-reversi/src/cpu";
import { seededRandom } from "../../../packages/four-shogi/bench/measurement";
import { fixture, move } from "../../../packages/four-shogi/bench/positionFixture";
import { fourGomokuPracticeStorage } from "../src/features/practice/fourGomokuPracticeGame";
import { fourReversiPracticeStorage } from "../src/features/practice/fourReversiPracticeGame";
import {
  handleCpuActionRequest as gomokuCpu,
  handleCpuRequest as gomokuRequest,
} from "../src/features/practice/fourGomokuCpuAction";
import {
  handleCpuActionRequest as reversiCpu,
  handleCpuRequest as reversiRequest,
} from "../src/features/practice/fourReversiCpuAction";
import { handleCpuActionRequest as shogiCpu } from "../src/features/practice/fourShogiCpuAction";
import { buildPracticeReplay } from "../src/features/practice/fourShogiPracticeReplay";
import {
  readPracticeMatch,
  savePracticeMatch,
} from "../src/features/practice/fourShogiPracticeStorage";
import { practiceStartedEvent } from "../src/features/practice/practiceAnalytics";
import { practiceGames } from "../src/features/practice/practiceGames";
import { practiceStorageKey } from "../src/features/practice/practiceStorage";

const reversi = practiceGames["four-reversi"];
const gomoku = practiceGames["four-gomoku"];
const shogi = practiceGames["four-shogi"];

function options(level: 1 | 2 = 2, random = () => 0.99) {
  let id = 0;
  return {
    level,
    mode: "doubles" as const,
    random,
    newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}`,
    startedAtMs: 123,
  };
}

const place = (x: number, y: number) => ({
  type: "placeStone" as const,
  position: { x, y },
});

function play<Match extends { humanSide: string; state: { turn: string | null } }, Action>(
  progression: {
    applyHumanAction: (match: Match, action: Action) => Match;
    applyCpuAction: (match: Match, action: Action) => Match;
  },
  match: Match,
  maxMoves: number,
  choose: (match: Match, humanTurn: boolean) => Action | null,
) {
  for (let i = 0; i < maxMoves && match.state.turn !== null; i++) {
    const humanTurn = match.state.turn === match.humanSide;
    const action = choose(match, humanTurn);
    if (!action) throw new Error("着手がありません。");
    const next = humanTurn
      ? progression.applyHumanAction(match, action)
      : progression.applyCpuAction(match, action);
    expect(next).not.toBe(match);
    match = next;
  }
  expect(match.state.turn).toBeNull();
  return match;
}

function expectTeams<Seat extends string>(
  players: readonly ({ kind: "human" | "cpu"; level?: 1 | 2 } & Partial<
    Record<"color" | "side", Seat | null>
  >)[],
  ownSeat: Seat,
  seats: readonly Seat[],
  level: 1 | 2,
) {
  const seatOf = (player: (typeof players)[number]) => player.color ?? player.side;
  const alliedSeat = seats[(seats.indexOf(ownSeat) + 2) % seats.length];
  expect(players.filter(({ kind }) => kind === "human").map(seatOf)).toEqual([ownSeat]);
  expect(players.filter(({ kind }) => kind === "cpu").map(({ level }) => level)).toEqual([
    level,
    level,
    level,
  ]);
  expect(players.find((player) => seatOf(player) === alliedSeat)?.kind).toBe("cpu");
}

test.each([
  { level: 1, seed: 1 },
  { level: 2, seed: 11 },
] as const)("四人リバーシのダブルス Lv$level はチームの石数で決着する", ({ level, seed }) => {
  const random = seededRandom(seed);
  const initial = reversi.createPracticeMatch(options(level, random));
  const playing = fourReversiRoomSchema.parse(reversi.toRoomView(initial));
  expect(playing.settings.mode).toBe("doubles");
  expectTeams(playing.players, initial.humanSide, colors, level);
  expect(reversi.selfRank(initial)).toBeNull();
  const match = play(reversi, initial, 56, ({ game, id, state }, humanTurn) => {
    // 探索量を固定して Lv2 の通し対局を再現します。
    if (!humanTurn && level === 2) {
      const position = chooseCpuMoveWithDiagnostics(state, {
        maxWork: 128,
      }).move;
      return position && { type: "placeStone", position };
    }
    return reversiCpu({ game, matchId: id, state, moveCount: state.moveNumber, level: 1 }, random)
      .action;
  });
  const { black, white, red, blue } = countStones(match.state.board);
  const teamTotals = { "black-red": black + red, "white-blue": white + blue };
  const winner =
    teamTotals["black-red"] === teamTotals["white-blue"]
      ? null
      : teamTotals["black-red"] > teamTotals["white-blue"]
        ? "black-red"
        : "white-blue";
  if (level === 1) expect(teamTotals).toEqual({ "black-red": 32, "white-blue": 32 });
  else expect(winner).not.toBeNull();
  expect(match.state.result).toMatchObject({
    mode: "doubles",
    teamTotals,
    winner,
  });
  const humanTeam =
    match.humanSide === "black" || match.humanSide === "red" ? "black-red" : "white-blue";
  expect(reversi.selfRank(match)).toBe(winner === null || winner === humanTeam ? 1 : 2);
  const room = fourReversiRoomSchema.parse(reversi.toRoomView(match));
  expect(room.lastRound?.replay?.steps.at(-1)?.game).toEqual(match.state);
});

test.each([1, 2] as const)("四人五目並べのダブルス Lv%d はチームの五連で決着する", (level) => {
  const random = seededRandom(29);
  const initial = gomoku.createPracticeMatch(options(level, random));
  const playing = fourGomokuRoomSchema.parse(gomoku.toRoomView(initial));
  expect(playing.settings.mode).toBe("doubles");
  expectTeams(playing.players, initial.humanSide, colors, level);
  expect(gomoku.selfRank(initial)).toBeNull();
  // 五目並べの Lv2 はエンジンで探索量が固定されています。
  const match = play(
    gomoku,
    initial,
    225,
    ({ game, id, state }, humanTurn) =>
      gomokuCpu(
        {
          game,
          matchId: id,
          state,
          moveCount: state.moveNumber,
          level: humanTurn ? 1 : level,
        },
        random,
      ).action,
  );
  const last = match.events.at(-1);
  if (last?.type !== "place") throw new Error("最後の着手がありません。");
  const winner = last.color === "black" || last.color === "red" ? "black-red" : "white-blue";
  expect(match.state.result).toEqual({
    mode: "doubles",
    reason: "five",
    winner,
  });
  const room = fourGomokuRoomSchema.parse(gomoku.toRoomView(match));
  expect(room.lastRound?.replay.steps.at(-1)?.game).toEqual(match.state);
});

test.each([
  { level: 1, seed: 1 },
  { level: 2, seed: 7 },
] as const)("四人将棋のダブルス Lv$level は最初の脱落で終局する", ({ level, seed }) => {
  const random = seededRandom(seed);
  const initial = shogi.createPracticeMatch(options(level, random));
  const playing = fourShogiRoomSchema.parse(shogi.toRoomView(initial));
  expect(playing.settings).toMatchObject({
    mode: "doubles",
    threePlayerAttackProhibited: true,
  });
  expectTeams(playing.players, initial.humanSide, sides, level);
  expect(shogi.selfRank(initial)).toBeNull();
  const match = play(shogi, initial, 160, ({ game, id, state }, humanTurn) => {
    if (!humanTurn && level === 2)
      return chooseCpuActionWithDiagnostics(state, { maxWork: 128 }).action;
    return shogiCpu({ game, matchId: id, state, moveCount: state.moveNumber, level: 1 }, random)
      .action;
  });
  expect(match.state.eliminations).toHaveLength(1);
  const [{ side, rank }] = match.state.eliminations;
  expect(rank).toBeNull();
  expect(match.state.result).toEqual({
    mode: "doubles",
    reason: "team_eliminated",
    winner: side === "south" || side === "north" ? "west-east" : "south-north",
  });
  const room = fourShogiRoomSchema.parse(shogi.toRoomView(match));
  expect(room.lastRound?.game.result).toEqual(match.state.result);
});

test("ダブルスでは投了で直ちに終局し、計測に CPU 3 人とチームの敗北を渡す", () => {
  const reversiMatch = reversi.createPracticeMatch(options());
  const gomokuMatch = gomoku.createPracticeMatch(options());
  const shogiMatch = shogi.createPracticeMatch(options());
  for (const match of [reversiMatch, gomokuMatch, shogiMatch]) {
    expect(practiceStartedEvent(match)).toMatchObject({
      mode: "doubles",
      cpus: 3,
      cpuLevel: 2,
    });
  }
  const reversiResult = reversi.resign(reversiMatch);
  const gomokuResult = gomoku.resign(gomokuMatch);
  const shogiResult = shogi.resign(shogiMatch);
  for (const match of [reversiResult, gomokuResult, shogiResult]) {
    expect(match.state.status).toBe("finished");
    expect(match.state.result).toMatchObject({
      mode: "doubles",
      reason: "team_eliminated",
    });
    expect(match.events).toHaveLength(1);
  }
  expect([
    reversi.selfRank(reversiResult),
    gomoku.selfRank(gomokuResult),
    shogi.selfRank(shogiResult),
  ]).toEqual([2, 2, 2]);
  expect([
    reversi.endReason(reversiResult),
    gomoku.endReason(gomokuResult),
    shogi.endReason(shogiResult),
  ]).toEqual(["resigned", "resigned", "resigned"]);
  expect(
    reversiRequest({
      game: reversiResult.game,
      matchId: reversiResult.id,
      moveCount: 0,
      state: reversiResult.state,
      humanSide: reversiResult.humanSide,
      finish: true,
    }),
  ).toHaveProperty("finished", null);
});

test("四人五目並べは黒と赤の混色の五連が成立する", () => {
  let match = gomoku.createPracticeMatch(options());
  for (const [x, y] of [
    [0, 0],
    [0, 2],
    [1, 0],
    [0, 4],
    [2, 0],
    [2, 2],
    [3, 0],
    [2, 4],
  ]) {
    const apply =
      match.state.turn === match.humanSide ? gomoku.applyHumanAction : gomoku.applyCpuAction;
    match = apply(match, place(x, y));
  }
  match = gomoku.applyHumanAction(match, place(4, 0));
  expect(match.state.board[0].slice(0, 5)).toEqual(["black", "red", "black", "red", "black"]);
  expect(match.state.result).toEqual({
    mode: "doubles",
    reason: "five",
    winner: "black-red",
  });
  expect(gomoku.selfRank(match)).toBe(1);
});

test("四人五目並べは五連のない満盤で引き分けになる", () => {
  const initial = gomoku.createPracticeMatch(options());
  const teams = {
    "black-red": [] as [number, number][],
    "white-blue": [] as [number, number][],
  };
  for (let y = 0; y < 15; y++) {
    for (let x = 0; x < 15; x++) {
      teams[(x + 2 * y) % 4 < 2 ? "black-red" : "white-blue"].push([x, y]);
    }
  }
  const match = play(gomoku, initial, 225, ({ state }) => {
    const team = state.turn === "black" || state.turn === "red" ? "black-red" : "white-blue";
    const position = teams[team].pop();
    return position ? place(...position) : null;
  });
  expect(match.events).toHaveLength(225);
  expect(match.state.result).toEqual({
    mode: "doubles",
    reason: "board_full",
    winner: null,
  });
  expect(gomoku.selfRank(match)).toBe(1);
});

test("四人将棋は両チーム同時詰みで、自分が脱落しても引き分けになる", () => {
  const initial = shogi.createPracticeMatch(options(2, () => 0));
  const state = fixture({
    mode: "doubles",
    kings: { south: "E9" },
    pieces: [
      { side: "south", kind: "rook", at: "E2" },
      { side: "south", kind: "gold", at: "B3" },
      { side: "west", kind: "gold", at: "H3" },
      { side: "west", kind: "rook", at: "G1" },
      { side: "south", kind: "pawn", promoted: true, at: "F1" },
    ],
  });
  const match = shogi.applyCpuAction(
    {
      ...initial,
      humanSide: "north",
      state: { ...state, players: initial.state.players },
    },
    move("E2", "E1"),
  );
  expect(match.state.eliminations.map(({ side }) => side)).toEqual(["west", "north"]);
  expect(match.state.result).toEqual({
    mode: "doubles",
    reason: "simultaneous_mate",
    winner: null,
  });
  expect(shogi.selfRank(match)).toBe(1);
  expect(shogi.endReason(match)).toBe("checkmate");
});

test("四人将棋は味方に合法手がなくなると自分が残っていても敗北する", () => {
  const initial = shogi.createPracticeMatch(options(2, () => 0));
  expect(initial.humanSide).toBe("east");
  const state = fixture({
    mode: "doubles",
    pieces: [
      { side: "south", kind: "gold", at: "B3" },
      { side: "south", kind: "gold", at: "C2" },
      { side: "south", kind: "pawn", at: "F6" },
    ],
  });
  const match = shogi.applyCpuAction(
    { ...initial, state: { ...state, players: initial.state.players } },
    move("F6", "F5"),
  );
  expect(match.state.eliminations).toEqual([
    { side: "west", reason: "no_legal_actions", rank: null, group: 1 },
  ]);
  expect(match.state.result).toEqual({
    mode: "doubles",
    reason: "team_eliminated",
    winner: "south-north",
  });
  expect(shogi.selfRank(match)).toBe(2);
  expect(shogi.endReason(match)).toBe("finished");
});

test("ダブルスの対局を割り当てごと保存し、局面と終局を復元する", async () => {
  const values = new Map<string, string>();
  const storage = {
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    getItem: (key: string) => values.get(key) ?? null,
  };
  const reversiInitial = reversi.createPracticeMatch(options());
  const reversiMatch = reversi.applyHumanAction(reversiInitial, place(2, 3));
  expect(reversiMatch.events).toHaveLength(1);
  const gomokuMatch = gomoku.applyHumanAction(gomoku.createPracticeMatch(options()), place(7, 7));
  const shogiMatch = shogi.resign(shogi.createPracticeMatch(options()));
  for (const [match, save, read] of [
    [
      reversiMatch,
      () => fourReversiPracticeStorage.savePracticeMatch(reversiMatch, storage),
      fourReversiPracticeStorage.readPracticeMatch,
    ],
    [
      gomokuMatch,
      () => fourGomokuPracticeStorage.savePracticeMatch(gomokuMatch, storage),
      fourGomokuPracticeStorage.readPracticeMatch,
    ],
    [shogiMatch, () => savePracticeMatch(shogiMatch, storage), readPracticeMatch],
  ] as const) {
    expect(save()).toBe(true);
    expect(JSON.parse(storage.getItem(practiceStorageKey(match.game)) ?? "{}")).toMatchObject({
      version: 3,
      mode: "doubles",
    });
    expect(await read({ storage })).toEqual({ match, failed: false });
  }
  expect(await fourReversiPracticeStorage.readPracticeMatch({ storage })).toEqual({
    match: reversiMatch,
    failed: false,
  });
  expect(await fourGomokuPracticeStorage.readPracticeMatch({ storage })).toEqual({
    match: gomokuMatch,
    failed: false,
  });
  const frames = await buildPracticeReplay(shogiMatch, new AbortController().signal);
  expect(frames.at(-1)?.game.result).toEqual(shogiMatch.state.result);
  const key = practiceStorageKey("four-shogi");
  const snapshot = JSON.parse(storage.getItem(key) ?? "{}");
  for (const mode of [undefined, "unknown"]) {
    storage.setItem(key, JSON.stringify({ ...snapshot, mode }));
    expect(await readPracticeMatch({ storage })).toEqual({
      match: null,
      failed: true,
    });
  }
  const singlesMatch = shogi.resign(shogi.createPracticeMatch({ ...options(), mode: "singles" }));
  expect(savePracticeMatch(singlesMatch, storage)).toBe(true);
  const singlesSnapshot = JSON.parse(storage.getItem(key) ?? "{}");
  storage.setItem(key, JSON.stringify({ ...singlesSnapshot, version: 2, mode: undefined }));
  expect(await readPracticeMatch({ storage })).toEqual({
    match: singlesMatch,
    failed: false,
  });
});

test("二人用ゲームの練習対局ではダブルスを開始できない", () => {
  for (const game of ["reversi", "gomoku", "shogi"] as const) {
    expect(() => practiceGames[game].createPracticeMatch(options())).toThrow(TypeError);
  }
});

test("シングルスの四人リバーシと四人五目並べは投了後の CPU の着手ごと保存を復元する", async () => {
  const values = new Map<string, string>();
  const storage = {
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    getItem: (key: string) => values.get(key) ?? null,
  };
  const cases = [
    [reversi, reversiRequest, fourReversiPracticeStorage],
    [gomoku, gomokuRequest, fourGomokuPracticeStorage],
  ] as const;
  for (const [progression, request, codec] of cases) {
    const random = seededRandom(3);
    let match = progression.createPracticeMatch({
      ...options(1, random),
      mode: "singles",
    });
    while (match.state.turn !== match.humanSide) {
      const { game, id, state } = match;
      const cpu = game === "four-reversi" ? reversiCpu : gomokuCpu;
      const action = cpu(
        {
          game,
          matchId: id,
          state,
          moveCount: state.moveNumber,
          level: 1,
        } as never,
        random,
      ).action;
      match = progression.applyCpuAction(match as never, action as never) as never;
    }
    const resigned = progression.resign(match as never);
    expect(resigned.state.status).toBe("playing");
    const { finished } = request(
      {
        game: resigned.game,
        matchId: resigned.id,
        moveCount: resigned.state.moveNumber,
        state: resigned.state,
        humanSide: resigned.humanSide,
        finish: true,
      } as never,
      random,
    ) as {
      finished: {
        state: typeof resigned.state;
        events: typeof resigned.events;
      };
    };
    const ended = {
      ...resigned,
      state: finished.state,
      events: [...resigned.events, ...finished.events],
    };
    expect(ended.state.status).toBe("finished");
    expect(codec.savePracticeMatch(ended as never, storage)).toBe(true);
    expect(await codec.readPracticeMatch({ storage })).toEqual({
      match: ended,
      failed: false,
    });
  }
});
