import type { CpuLevel, RoomMode } from "@tetraboard/protocol";
import { gameCatalog, type GameId } from "@tetraboard/protocol/games";

export type PracticeOptions = { level: CpuLevel; mode: RoomMode };
export type LobbyPracticeEntry = PracticeOptions & { entry: "lobby" };

export function readLobbyPracticeEntry(game: GameId, state: unknown): LobbyPracticeEntry | null {
  if (!state || typeof state !== "object") return null;
  const { entry, level, mode } = state as Record<string, unknown>;
  if (
    entry !== "lobby" ||
    (level !== 1 && level !== 2) ||
    (mode !== "singles" && !(mode === "doubles" && gameCatalog[game].hasModes))
  )
    return null;
  return { entry, level, mode };
}

export function readPracticeOptions(game: GameId): PracticeOptions {
  const defaults: PracticeOptions = { level: 1, mode: "singles" };
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(`tetraboard:practice-options:${game}`) ?? "null",
    ) as Partial<PracticeOptions> | null;
    return {
      level: saved?.level === 2 ? 2 : defaults.level,
      mode: gameCatalog[game].hasModes && saved?.mode === "doubles" ? "doubles" : defaults.mode,
    };
  } catch {
    return defaults;
  }
}

export function savePracticeOptions(game: GameId, options: PracticeOptions): void {
  try {
    sessionStorage.setItem(`tetraboard:practice-options:${game}`, JSON.stringify(options));
  } catch {
    // 保存できなくても対局は始められます。
  }
}
