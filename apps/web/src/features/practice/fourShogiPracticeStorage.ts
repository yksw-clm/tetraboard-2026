import {
  handPieceKinds,
  sides,
  type FourShogiAction,
  type Position,
} from "@tetraboard/four-shogi/game";
import { fourShogiCatalog } from "@tetraboard/four-shogi/catalog";
import type { PracticeMatch } from "./fourShogiPracticeGame";
import { practiceGames } from "./practiceGames";
import { createPracticeStorage, isLocalId, isRecord, readMatchMetadata } from "./practiceStorage";

const game = "four-shogi";
const { applyCpuAction, applyHumanAction, initializePracticeMatch, resign } = practiceGames[game];

function snapshot(match: PracticeMatch) {
  const { id, humanSide, level, startedAtMs, entry, endReported, state, events } = match;
  // 盤面と千日手の記録を着手から復元し、局面を重複して保存しません。
  return {
    id,
    humanSide,
    level,
    startedAtMs,
    entry,
    endReported,
    players: state.players,
    moves: events.filter((event) => event.type === "action").map((event) => event.action),
    resigned: events.at(-1)?.type === "eliminate",
  };
}

function isCoordinate(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 8;
}

function readPosition(value: unknown): Position | null {
  return isRecord(value) && isCoordinate(value.x) && isCoordinate(value.y)
    ? { x: value.x, y: value.y }
    : null;
}

function readAction(value: unknown): FourShogiAction | null {
  if (!isRecord(value)) return null;
  const to = readPosition(value.to);
  if (!to) return null;
  if (value.type === "movePiece") {
    const from = readPosition(value.from);
    return from && typeof value.promote === "boolean"
      ? { type: "movePiece", from, to, promote: value.promote }
      : null;
  }
  if (value.type !== "dropPiece") return null;
  const pieceKind = handPieceKinds.find((kind) => kind === value.pieceKind);
  return pieceKind ? { type: "dropPiece", pieceKind, to } : null;
}

async function restore(
  value: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<PracticeMatch | null> {
  const metadata = readMatchMetadata(value);
  const humanSide = sides.find((side) => side === value.humanSide);
  const { players, moves, resigned } = value;
  if (
    !metadata ||
    !humanSide ||
    !isRecord(players) ||
    !Array.isArray(moves) ||
    typeof resigned !== "boolean"
  )
    return null;

  const { south, west, north, east } = players;
  if (!isLocalId(south) || !isLocalId(west) || !isLocalId(north) || !isLocalId(east)) return null;

  let match = initializePracticeMatch(
    { ...metadata, humanSide },
    { ...fourShogiCatalog.defaultSettings, players: { south, west, north, east } },
  );

  // 毎手すべての反復履歴をコピーせず、今回の着手が加えた分だけを取り込みます。
  const repetitions: Record<string, number> = { ...match.state.repetitions };
  const lookup = (key: string) => repetitions[key] ?? 0;
  const events: PracticeMatch["events"][number][] = [];
  let sliceStarted = performance.now();
  function advance(apply: (current: PracticeMatch) => PracticeMatch) {
    const current = { ...match, state: { ...match.state, repetitions: {} }, events: [] };
    const next = apply(current);
    if (next === current) return false;
    Object.assign(repetitions, next.state.repetitions);
    events.push(...next.events);
    match = next;
    return true;
  }
  for (const move of moves as unknown[]) {
    const action = readAction(move);
    if (!action) return null;
    const apply = match.state.turn === humanSide ? applyHumanAction : applyCpuAction;
    if (!advance((current) => apply(current, action, lookup))) return null;
    if (performance.now() - sliceStarted >= 12) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      signal?.throwIfAborted();
      sliceStarted = performance.now();
    }
  }
  if (resigned && !advance((current) => resign(current, lookup))) return null;
  return { ...match, state: { ...match.state, repetitions }, events };
}

export const { savePracticeMatch, readPracticeMatch, clearPracticeMatch } = createPracticeStorage(
  game,
  { snapshot, restore },
  "tetraboard:four-shogi-practice",
);
