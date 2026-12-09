import type { RoomMode } from "@tetraboard/protocol";
import { localCpuMatchEntries } from "@tetraboard/protocol/funnel-events";
import type { GameId } from "@tetraboard/protocol/games";

const version = 3;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function practiceStorageKey(game: GameId): string {
  return `tetraboard:practice:${game}`;
}

export function createPracticeStorage<Match extends { mode: RoomMode }>(
  game: GameId,
  codec: {
    snapshot: (match: Match) => Record<string, unknown>;
    restore: (
      snapshot: Record<string, unknown>,
      signal?: AbortSignal,
    ) => Match | null | Promise<Match | null>;
  },
  legacyKey?: string,
) {
  const key = practiceStorageKey(game);
  return {
    savePracticeMatch(match: Match, storage?: Pick<Storage, "setItem">): boolean {
      try {
        (storage ?? sessionStorage).setItem(
          key,
          JSON.stringify({ ...codec.snapshot(match), mode: match.mode, version }),
        );
        return true;
      } catch {
        return false;
      }
    },

    async readPracticeMatch({
      storage,
      signal,
    }: { storage?: Pick<Storage, "getItem">; signal?: AbortSignal } = {}): Promise<{
      match: Match | null;
      failed: boolean;
    }> {
      try {
        const source = storage ?? sessionStorage;
        const raw = source.getItem(key);
        if (raw === null) {
          return {
            match: null,
            failed: legacyKey !== undefined && source.getItem(legacyKey) !== null,
          };
        }
        const snapshot: unknown = JSON.parse(raw);
        if (!isRecord(snapshot)) return { match: null, failed: true };
        if (snapshot.version === 2 && game === "four-shogi" && !("mode" in snapshot)) {
          // 版 2 で保存できた対局は四人将棋のシングルスだけです。
          snapshot.mode = "singles";
        } else if (snapshot.version !== version) {
          return { match: null, failed: true };
        }
        const match = await codec.restore(snapshot, signal);
        return { match, failed: match === null };
      } catch {
        return { match: null, failed: true };
      }
    },

    clearPracticeMatch(): void {
      try {
        if (legacyKey !== undefined) sessionStorage.removeItem(legacyKey);
        sessionStorage.removeItem(key);
      } catch {
        // 保存領域を使えない場合も退室できます。
      }
    },
  };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isLocalId(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

export function readMatchMetadata(value: Record<string, unknown>) {
  const { id, level, mode, startedAtMs, endReported } = value;
  const entry = localCpuMatchEntries.find((entry) => entry === value.entry);
  if (
    !isLocalId(id) ||
    (level !== 1 && level !== 2) ||
    (mode !== "singles" && mode !== "doubles") ||
    typeof startedAtMs !== "number" ||
    !Number.isSafeInteger(startedAtMs) ||
    startedAtMs < 0 ||
    !entry ||
    typeof endReported !== "boolean"
  )
    return null;
  return { id, level, mode, startedAtMs, entry, endReported } as const;
}

export function readBoardPosition(value: unknown, size: number) {
  function isCoordinate(coordinate: unknown): coordinate is number {
    return (
      typeof coordinate === "number" &&
      Number.isInteger(coordinate) &&
      coordinate >= 0 &&
      coordinate < size
    );
  }
  return isRecord(value) && isCoordinate(value.x) && isCoordinate(value.y)
    ? { x: value.x, y: value.y }
    : null;
}
