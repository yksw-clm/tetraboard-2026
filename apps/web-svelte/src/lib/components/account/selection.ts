import {
  defaultGameId,
  gameCatalog,
  gameIds,
  isGameId,
  type GameId,
} from "@tetraboard/protocol/games";
import type { RoomMode, MatchHistoryFilter } from "@tetraboard/protocol";
export type Selection = { game: GameId; modes: Record<GameId, RoomMode> };
export type AccountState = {
  accountSelection?: Selection;
  accountSelections?: Partial<Record<"history" | "stats", Selection>>;
  accountHistoryFilter?: { owner: string; value: MatchHistoryFilter };
  supporterCheckoutReturn?: boolean;
};
export function readSelection(state: AccountState): Selection {
  const candidates = [
    state.accountSelection,
    state.accountSelections?.history,
    state.accountSelections?.stats,
  ];
  const game = candidates.find((s) => isGameId(s?.game))?.game ?? defaultGameId;
  const modes = Object.fromEntries(
    gameIds.map((id) => {
      const mode = candidates
        .map((s) => s?.modes?.[id])
        .find((m) => m === "singles" || m === "doubles");
      return [id, gameCatalog[id].hasModes && mode === "doubles" ? "doubles" : "singles"];
    }),
  ) as Selection["modes"];
  return { game, modes };
}
