import { expect, test } from "bun:test";
import {
  getActionAvailability,
  getActiveSides,
  getCheckState,
  getLegalActions,
  type Side,
} from "@tetraboard/four-shogi";
import { chooseCpuActionWithDiagnostics } from "@tetraboard/four-shogi/cpu";
import { fourShogiRoomSchema } from "@tetraboard/protocol";
import { seededRandom } from "../../../packages/four-shogi/bench/measurement";
import { fixture, move } from "../../../packages/four-shogi/bench/positionFixture";
import {
  readPracticeMatch,
  savePracticeMatch,
} from "../src/features/practice/fourShogiPracticeStorage";
import { handleCpuActionRequest } from "../src/features/practice/fourShogiCpuAction";
import { practiceGames } from "../src/features/practice/practiceGames";

const {
  applyCpuAction,
  applyHumanAction,
  createPracticeMatch,
  moveCount,
  resign,
  selfRank,
  toRoomView,
} = practiceGames["four-shogi"];

function start(sample = 0.99) {
  let id = 0;
  return createPracticeMatch({
    random: () => sample,
    newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}`,
    startedAtMs: 123,
  });
}

test("4 席を割り当てて南から開始し、手番と合法性を検査する", () => {
  const match = start();
  expect(match.humanSide).toBe("south");
  expect(start(0).humanSide).toBe("east");
  expect(match.level).toBe(1);
  expect(new Set(Object.values(match.state.players)).size).toBe(4);
  const legal = getLegalActions(match.state)[0];
  expect(applyCpuAction(match, legal)).toBe(match);
  expect(applyHumanAction(match, move("A1", "A2"))).toBe(match);
  const next = applyHumanAction(match, legal);
  expect(moveCount(next)).toBe(1);
  expect(moveCount(match)).toBe(0);
  expect(next.events).toEqual([{ type: "action", side: "south", action: legal }]);
  expect(applyHumanAction(next, getLegalActions(next.state)[0])).toBe(next);
  expect(resign(next)).toBe(next);
});

test("投了後は人間を4位、残ったCPUを同率1位として終局する", () => {
  const initial = start();
  const result = resign(initial);
  expect(result.state.eliminations).toEqual([
    { side: "south", reason: "resigned", rank: 4, group: 1 },
  ]);
  expect(selfRank(result)).toBe(4);
  expect(result.state.result).toEqual({
    mode: "singles",
    reason: "no_humans",
    standings: [
      { side: "west", rank: 1 },
      { side: "north", rank: 1 },
      { side: "east", rank: 1 },
      { side: "south", rank: 4 },
    ],
  });
  expect(moveCount(result)).toBe(0);
  expect(resign(result)).toBe(result);
});

test.each([
  {
    side: "east" as Side,
    reason: "checkmate",
    state: fixture({
      threePlayerAttackProhibited: true,
      kings: { north: "E1" },
      pieces: [
        { side: "south", kind: "rook", at: "I5" },
        { side: "south", kind: "gold", at: "I7" },
        { side: "south", kind: "gold", at: "H8" },
      ],
    }),
    action: move("I7", "H7"),
  },
  {
    side: "west" as Side,
    reason: "no_legal_actions",
    state: fixture({
      threePlayerAttackProhibited: true,
      pieces: [
        { side: "south", kind: "gold", at: "B3" },
        { side: "south", kind: "gold", at: "C2" },
        { side: "south", kind: "pawn", at: "F6" },
      ],
    }),
    action: move("F6", "F5"),
  },
])("$reason で人間が脱落した着手で終局する", ({ side, state, reason, action }) => {
  const initial = start();
  const result = applyCpuAction(
    {
      ...initial,
      humanSide: side,
      state: { ...state, players: initial.state.players },
    },
    action,
  );
  expect(result.state.result?.reason).toBe("no_humans");
  expect(result.state.eliminations).toEqual([{ side, reason, rank: 4, group: 1 }]);
  expect(selfRank(result)).toBe(4);
  expect(result.eliminatedHands[side]).toEqual(state.hands[side]);
  expect(getLegalActions(result.state)).toEqual([]);
});

test("対局中と終局後の表示はルームのスキーマに適合する", () => {
  const match = start();
  const playing = fourShogiRoomSchema.parse(toRoomView(match));
  expect(playing.status).toBe("playing");
  expect(playing.players.filter(({ kind }) => kind === "human")).toHaveLength(1);
  expect(playing.players.filter(({ kind }) => kind === "cpu")).toHaveLength(3);
  expect(playing.legalActions).toEqual(getActionAvailability(match.state).legalActions);
  expect(playing.checkState).toEqual(getCheckState(match.state));
  expect(playing.game).not.toHaveProperty("repetitions");
  const finished = fourShogiRoomSchema.parse(toRoomView(resign(match)));
  expect(finished.status).toBe("waiting");
  expect(finished.lastRound?.game.result.reason).toBe("no_humans");
  expect(finished.lastRound?.eventCount).toBe(1);
});

test("着手履歴と千日手の回数を含む対局を保存・復元する", async () => {
  const match = { ...start(), level: 2 as const, entry: "rematch" as const };
  let storageValue: string | null = null;
  const storage = {
    getItem: () => storageValue,
    setItem: (_key: string, value: string) => {
      storageValue = value;
    },
  };
  let next = applyHumanAction(match, getLegalActions(match.state)[0]);
  while (next.state.turn !== next.humanSide) {
    next = applyCpuAction(next, getLegalActions(next.state)[0]);
  }
  expect(savePracticeMatch(next, storage)).toBe(true);
  expect(await readPracticeMatch({ storage })).toEqual({
    match: next,
    failed: false,
  });
  const finished = { ...resign(next), endReported: true };
  expect(savePracticeMatch(finished, storage)).toBe(true);
  expect(await readPracticeMatch({ storage })).toEqual({
    match: finished,
    failed: false,
  });
});

test("旧版・壊れたデータ・不正な着手・保存領域の例外を扱う", async () => {
  let written = "";
  const match = start();
  savePracticeMatch(match, {
    setItem: (_key, value) => {
      written = value;
    },
  });
  const snapshot = JSON.parse(written);
  for (const raw of [
    "{",
    "{}",
    JSON.stringify({ ...snapshot, version: 1 }),
    JSON.stringify({ ...snapshot, moves: [move("A1", "A2")] }),
    JSON.stringify({ ...snapshot, moves: [{ type: "movePiece", to: null }] }),
  ])
    expect(await readPracticeMatch({ storage: { getItem: () => raw } })).toEqual({
      match: null,
      failed: true,
    });
  expect(await readPracticeMatch({ storage: { getItem: () => null } })).toEqual({
    match: null,
    failed: false,
  });
  function denied(): never {
    throw new Error("Storage unavailable");
  }
  expect(savePracticeMatch(match, { setItem: denied })).toBe(false);
  expect(await readPracticeMatch({ storage: { getItem: denied } })).toEqual({
    match: null,
    failed: true,
  });
});

test.each([
  { level: 1 as const, seed: 1, expectedMoves: 276, expectedRank: 3 },
  { level: 1 as const, seed: 5, expectedMoves: 105, expectedRank: 4 },
  { level: 2 as const, seed: 7, expectedMoves: 13, expectedRank: 4 },
])(
  "Lv$level の seed $seed は全手が合法で人間の脱落時に終局する",
  async ({ level, seed, expectedMoves, expectedRank }) => {
    const random = seededRandom(seed);
    let match = createPracticeMatch({
      level,
      random,
      newId: () => crypto.randomUUID(),
      startedAtMs: 0,
    });
    while (match.state.status === "playing" && moveCount(match) < expectedMoves) {
      const humanTurn = match.state.turn === match.humanSide;
      // 通し対局では、各手の進行を確かめるために Lv2 の探索量を固定します。
      const action =
        !humanTurn && level === 2
          ? chooseCpuActionWithDiagnostics(match.state, { maxWork: 128 }).action
          : handleCpuActionRequest(
              {
                game: match.game,
                matchId: match.id,
                moveCount: moveCount(match),
                state: match.state,
                level: 1,
              },
              random,
            ).action;
      if (!action) throw new Error("着手がありません。");
      expect(getLegalActions(match.state)).toContainEqual(action);
      const next = humanTurn ? applyHumanAction(match, action) : applyCpuAction(match, action);
      expect(moveCount(next)).toBe(moveCount(match) + 1);
      if (next.state.eliminations.some(({ side }) => side === match.humanSide))
        expect(next.state.status).toBe("finished");
      match = next;
    }
    expect(moveCount(match)).toBe(expectedMoves);
    const { result } = match.state;
    expect(result?.reason).toBe("no_humans");
    const humanElimination = match.state.eliminations.find(({ side }) => side === match.humanSide);
    expect(selfRank(match)).toBe(humanElimination!.rank!);
    expect(selfRank(match)).toBe(expectedRank);
    expect(
      result?.mode === "singles" &&
        result.standings.filter(({ rank }) => rank === 1).map(({ side }) => side),
    ).toEqual(getActiveSides(match.state));
    let raw = "";
    savePracticeMatch(match, {
      setItem: (_, value) => {
        raw = value;
      },
    });
    expect(await readPracticeMatch({ storage: { getItem: () => raw } })).toEqual({
      match,
      failed: false,
    });
  },
);
