import {
  applyAction,
  captureEliminatedHands,
  createInitialState,
  eliminateSide,
  finishWithoutHumans,
  getActionAvailability,
  getCheckState,
  sides,
  type EliminatedHands,
  type FourShogiAction,
  type FourShogiState,
  type Side,
} from "@tetraboard/four-shogi/game";
import type { CpuLevel } from "@tetraboard/four-shogi/cpu";
import type { FourShogiReplayEvent } from "@tetraboard/four-shogi/replay";
import type { FourShogiPublicState, FourShogiRoom } from "@tetraboard/protocol";
import type { LocalCpuMatchEntry } from "@tetraboard/protocol/funnel-events";

type PracticeEvent =
  | Extract<FourShogiReplayEvent, { type: "action" }>
  | {
      type: "eliminate";
      side: Side;
      reason: "resigned";
    };

export type PracticeMatch = Readonly<{
  id: string;
  humanSide: Side;
  level: CpuLevel;
  startedAtMs: number;
  entry: LocalCpuMatchEntry;
  endReported: boolean;
  state: FourShogiState;
  eliminatedHands: EliminatedHands;
  events: readonly PracticeEvent[];
}>;

export function createPracticeMatch({
  level = 1,
  random,
  newId,
  startedAtMs,
  entry = "direct",
}: {
  level?: CpuLevel;
  random: () => number;
  newId: () => string;
  startedAtMs: number;
  entry?: LocalCpuMatchEntry;
}): PracticeMatch {
  const id = newId();
  const humanId = newId();
  const seats = [humanId, newId(), newId(), newId()];
  for (let index = seats.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [seats[index], seats[other]] = [seats[other], seats[index]];
  }
  return initializePracticeMatch(
    { id, humanSide: sides[seats.indexOf(humanId)], level, startedAtMs, entry, endReported: false },
    { south: seats[0], west: seats[1], north: seats[2], east: seats[3] },
  );
}

export function initializePracticeMatch(
  metadata: Pick<
    PracticeMatch,
    "id" | "humanSide" | "level" | "startedAtMs" | "entry" | "endReported"
  >,
  players: FourShogiState["players"],
): PracticeMatch {
  return {
    ...metadata,
    state: createInitialState({ mode: "singles", players }),
    eliminatedHands: {},
    events: [],
  };
}

export function applyPracticeEvent(
  match: PracticeMatch,
  event: PracticeEvent,
  repetitionLookup?: Parameters<typeof applyAction>[3],
): PracticeMatch {
  const result =
    event.type === "action"
      ? applyAction(match.state, event.side, event.action, repetitionLookup)
      : eliminateSide(match.state, event.side, event.reason, repetitionLookup);
  if (!result.ok) return match;
  const state = result.eliminations.some(({ side }) => side === match.humanSide)
    ? finishWithoutHumans(result.state)
    : result.state;
  return {
    ...match,
    state,
    eliminatedHands: captureEliminatedHands(match.eliminatedHands, match.state, state),
    events: [...match.events, event],
  };
}

export function applyHumanAction(match: PracticeMatch, action: FourShogiAction): PracticeMatch {
  return applyPracticeEvent(match, { type: "action", side: match.humanSide, action });
}

export function applyCpuAction(match: PracticeMatch, action: FourShogiAction): PracticeMatch {
  const { turn } = match.state;
  if (turn === null || turn === match.humanSide) return match;
  return applyPracticeEvent(match, { type: "action", side: turn, action });
}

export function resign(match: PracticeMatch): PracticeMatch {
  return applyPracticeEvent(match, {
    type: "eliminate",
    side: match.humanSide,
    reason: "resigned",
  });
}

export function selfRank({ state, humanSide }: PracticeMatch): number | null {
  return state.result?.mode === "singles"
    ? (state.result.standings.find(({ side }) => side === humanSide)?.rank ?? null)
    : null;
}

export function moveCount(match: PracticeMatch): number {
  return match.state.moveNumber;
}

function toPublicGame(state: FourShogiState): FourShogiPublicState {
  const {
    repetitions: _repetitions,
    board,
    eliminations,
    drawProposals,
    attackRelations,
    recaptureSquares,
    result,
    status,
    turn,
    ...base
  } = state;
  const game = {
    ...base,
    board: board.map((row) => [...row]),
    eliminations: [...eliminations],
    drawProposals: [...drawProposals],
    attackRelations: attackRelations.map((relation) => ({
      ...relation,
      reasons: [...relation.reasons],
      targetPieceIds: [...relation.targetPieceIds],
      pendingSides: [...relation.pendingSides],
    })),
    recaptureSquares: {
      south: [...recaptureSquares.south],
      west: [...recaptureSquares.west],
      north: [...recaptureSquares.north],
      east: [...recaptureSquares.east],
    },
  };
  return status === "playing"
    ? { ...game, status, turn, result }
    : {
        ...game,
        status,
        turn,
        result:
          result.mode === "singles" ? { ...result, standings: [...result.standings] } : result,
      };
}

export function toRoomView(
  match: PracticeMatch,
  identity: { name: string; avatarUrl: string | null } = { name: "プレイヤー", avatarUrl: null },
): FourShogiRoom {
  const { state, startedAtMs, level } = match;
  const game = toPublicGame(state);
  const shared = {
    id: "00000",
    instanceId: match.id,
    settings: {
      game: "four-shogi",
      mode: "singles",
      threePlayerAttackProhibited: state.threePlayerAttackProhibited,
      // ルーム表示の型に合わせるための値です。練習対局の計時には使いません。
      timeControl: { mainTimeMs: 300_000, byoyomiMs: 30_000 },
    },
    publicUpdatedAtMs: startedAtMs,
    lastActivityAtMs: startedAtMs,
    checkState: getCheckState(state),
  } as const;
  let cpuNumber = 0;
  const players = sides.map((side) => {
    const seat = { id: state.players[side], side, ready: true, reconnectDeadline: null } as const;
    return side === match.humanSide
      ? ({ ...seat, kind: "human", ...identity } as const)
      : ({ ...seat, kind: "cpu", name: `CPU ${++cpuNumber}`, level } as const);
  });
  if (game.status === "playing") {
    return {
      ...shared,
      status: "playing",
      roundId: match.id,
      positionRevision: match.events.length,
      players,
      game,
      eliminations: game.eliminations,
      clock: {
        remainingMainMs: { south: 0, west: 0, north: 0, east: 0 },
        turnStartedAt: startedAtMs,
        turnExpiresAt: startedAtMs,
      },
      lastRound: null,
      ...getActionAvailability(state),
    };
  }
  return {
    ...shared,
    status: "waiting",
    roundId: null,
    positionRevision: 0,
    players: players.map((player) => ({ ...player, side: null })),
    game: null,
    eliminations: [],
    clock: null,
    legalActions: [],
    threePlayerAttackForbiddenActions: [],
    lastRound: {
      roundId: match.id,
      game,
      players: players.map(({ id, name, side, ...player }) => ({
        id,
        side,
        name: player.kind === "cpu" ? `CPU Lv${level}` : name,
        appearance:
          player.kind === "cpu"
            ? { kind: "cpu", level }
            : { kind: "human", avatarUrl: player.avatarUrl },
      })),
      eventCount: match.events.length,
    },
  };
}
