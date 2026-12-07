import {
  handPieceKinds,
  sides,
  type FourShogiAction,
  type Position,
} from "@tetraboard/four-shogi/game";
import {
  applyCpuAction,
  applyHumanAction,
  initializePracticeMatch,
  resign,
  type PracticeMatch,
} from "./fourShogiPracticeGame";

const storageKey = "tetraboard:four-shogi-practice";
const version = 1;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function savePracticeMatch(
  match: PracticeMatch,
  storage?: Pick<Storage, "setItem">,
): boolean {
  try {
    const { id, humanSide, level, startedAtMs, entry, endReported, state, events } = match;
    // 盤面と千日手の記録を着手から復元し、局面を重複して保存しません。
    (storage ?? sessionStorage).setItem(
      storageKey,
      JSON.stringify({
        version,
        id,
        humanSide,
        level,
        startedAtMs,
        entry,
        endReported,
        players: state.players,
        moves: events.filter((event) => event.type === "action").map((event) => event.action),
        resigned: events.at(-1)?.type === "eliminate",
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export function loadPracticeMatch(storage?: Pick<Storage, "getItem">): PracticeMatch | null {
  try {
    const raw = (storage ?? sessionStorage).getItem(storageKey);
    return raw === null ? null : restore(JSON.parse(raw));
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLocalId(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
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

function restore(value: unknown): PracticeMatch | null {
  if (!isRecord(value) || value.version !== version || !isRecord(value.players)) return null;
  const { id, level, startedAtMs, entry, endReported, moves, resigned } = value;
  const { south, west, north, east } = value.players;
  const humanSide = sides.find((side) => side === value.humanSide);
  if (
    !humanSide ||
    !isLocalId(id) ||
    !isLocalId(south) ||
    !isLocalId(west) ||
    !isLocalId(north) ||
    !isLocalId(east) ||
    (level !== 1 && level !== 2) ||
    typeof startedAtMs !== "number" ||
    !Number.isSafeInteger(startedAtMs) ||
    startedAtMs < 0 ||
    (entry !== "direct" && entry !== "top_button" && entry !== "restart" && entry !== "rematch") ||
    typeof endReported !== "boolean" ||
    !Array.isArray(moves) ||
    typeof resigned !== "boolean"
  )
    return null;

  let match = initializePracticeMatch(
    { id, humanSide, level, startedAtMs, entry, endReported },
    { south, west, north, east },
  );
  for (const move of moves) {
    const action = readAction(move);
    if (!action) return null;
    const next =
      match.state.turn === humanSide
        ? applyHumanAction(match, action)
        : applyCpuAction(match, action);
    if (next === match) return null;
    match = next;
  }
  if (!resigned) return match;
  const finished = resign(match);
  return finished === match ? null : finished;
}
