import {
  handPieceKinds,
  sides,
  type FourShogiAction,
  type Position,
} from "@tetraboard/four-shogi/game";
import { localCpuMatchEntries } from "@tetraboard/protocol/funnel-events";
import {
  applyPracticeEvent,
  initializePracticeMatch,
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

export async function readPracticeMatch({
  storage,
  signal,
}: { storage?: Pick<Storage, "getItem">; signal?: AbortSignal } = {}): Promise<{
  match: PracticeMatch | null;
  failed: boolean;
}> {
  try {
    const raw = (storage ?? sessionStorage).getItem(storageKey);
    if (raw === null) return { match: null, failed: false };
    const saved = readSnapshot(JSON.parse(raw));
    const match = saved && (await restore(saved, signal));
    return { match, failed: match === null };
  } catch {
    return { match: null, failed: true };
  }
}

export function clearPracticeMatch(): void {
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    // 保存領域を使えない場合も退室できます。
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

function readSnapshot(value: unknown) {
  if (!isRecord(value) || value.version !== version || !isRecord(value.players)) return null;
  const { id, level, startedAtMs, endReported, moves, resigned } = value;
  const entry = localCpuMatchEntries.find((entry) => entry === value.entry);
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
    !entry ||
    typeof endReported !== "boolean" ||
    !Array.isArray(moves) ||
    typeof resigned !== "boolean"
  )
    return null;

  const match = initializePracticeMatch(
    { id, humanSide, level, startedAtMs, entry, endReported },
    { south, west, north, east },
  );
  return { match, moves: moves as unknown[], resigned };
}

async function restore(
  { match, moves, resigned }: NonNullable<ReturnType<typeof readSnapshot>>,
  signal: AbortSignal | undefined,
): Promise<PracticeMatch | null> {
  // 毎手すべての反復履歴をコピーせず、今回の着手が加えた分だけを取り込みます。
  const repetitions: Record<string, number> = { ...match.state.repetitions };
  const lookup = (key: string) => repetitions[key] ?? 0;
  const events: PracticeMatch["events"][number][] = [];
  let sliceStarted = performance.now();
  function advance(event: PracticeMatch["events"][number]) {
    const current = { ...match, state: { ...match.state, repetitions: {} }, events: [] };
    const next = applyPracticeEvent(current, event, lookup);
    if (next === current) return false;
    Object.assign(repetitions, next.state.repetitions);
    events.push(event);
    match = next;
    return true;
  }
  for (const move of moves) {
    const action = readAction(move);
    if (!action) return null;
    const { turn } = match.state;
    if (turn === null || !advance({ type: "action", side: turn, action })) return null;
    if (performance.now() - sliceStarted >= 12) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      signal?.throwIfAborted();
      sliceStarted = performance.now();
    }
  }
  if (resigned && !advance({ type: "eliminate", side: match.humanSide, reason: "resigned" }))
    return null;
  return { ...match, state: { ...match.state, repetitions }, events };
}
