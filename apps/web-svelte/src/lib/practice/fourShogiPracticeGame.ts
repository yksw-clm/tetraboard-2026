import {
  captureEliminatedHands,
  finishWithoutHumans,
  getActionAvailability,
  getCheckState,
  sides,
  teamForSide,
  type EliminatedHands,
  type FourShogiAction,
  type FourShogiState,
} from "@tetraboard/four-shogi/game";
import { fourShogiCatalog } from "@tetraboard/four-shogi/catalog";
import { fourShogiRules, type FourShogiTypes } from "@tetraboard/four-shogi/rules";
import {
  roomTimeControl,
  type FourShogiPublicState,
  type FourShogiRoom,
} from "@tetraboard/protocol";
import { createLocalMatch, doublesRank, type LocalMatch } from "./localMatch.ts";

type PracticeTypes = FourShogiTypes & { action: FourShogiAction };
type Details = { eliminatedHands: EliminatedHands };
export type PracticeMatch = LocalMatch<PracticeTypes, "four-shogi", Details>;

const progression = createLocalMatch<PracticeTypes, "four-shogi", Details>(
  { catalog: fourShogiCatalog, rules: fourShogiRules },
  {
    defaultLevel: 1,
    createSettings: (players, mode) => ({ ...fourShogiCatalog.defaultSettings, players, mode }),
    initialDetails: () => ({ eliminatedHands: {} }),
    afterTransition(match, next) {
      const state =
        match.mode === "singles" &&
        next.eliminations
          .slice(match.state.eliminations.length)
          .some(({ side }) => side === match.humanSide)
          ? finishWithoutHumans(next)
          : next;
      return {
        state,
        details: {
          eliminatedHands: captureEliminatedHands(match.eliminatedHands, match.state, state),
        },
      };
    },
  },
);

function selfRank({ state, humanSide }: PracticeMatch): number | null {
  const { result } = state;
  if (!result) return null;
  return result.mode === "singles"
    ? (result.standings.find(({ side }) => side === humanSide)?.rank ?? null)
    : doublesRank(result.winner, teamForSide(humanSide));
}

function moveCount(match: PracticeMatch): number {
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

function toRoomView(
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
      mode: state.mode,
      threePlayerAttackProhibited: state.threePlayerAttackProhibited,
      // ルーム表示の型に合わせるための値です。練習対局の計時には使いません。
      timeControl: roomTimeControl,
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

function endReason({ state, humanSide }: PracticeMatch) {
  const reason = state.eliminations.find(({ side }) => side === humanSide)?.reason;
  return reason === "resigned" || reason === "checkmate" || reason === "no_legal_actions"
    ? reason
    : "finished";
}

export const fourShogiPractice = { ...progression, moveCount, selfRank, endReason, toRoomView };
