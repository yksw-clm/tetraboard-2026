import type { GameId } from "@tetraboard/protocol/games";
import {
  createPracticeStorage,
  isLocalId,
  isRecord,
  readBoardPosition,
  readMatchMetadata,
} from "./practiceStorage.ts";

type Position = { x: number; y: number };

export function createStonePracticeStorage<
  Color extends string,
  Match extends NonNullable<ReturnType<typeof readMatchMetadata>> & {
    humanSide: Color;
    players: Record<Color, string>;
    state: { board: readonly unknown[] };
    events: readonly ({ type: "place"; position: Position } | { type: "eliminate" })[];
  },
>(
  game: GameId,
  colors: readonly Color[],
  {
    applyCpuAction,
    applyHumanAction,
    getTurn,
    initializePracticeMatch,
    resign,
  }: {
    initializePracticeMatch: (
      metadata: NonNullable<ReturnType<typeof readMatchMetadata>> & { humanSide: Color },
      players: Record<Color, string>,
    ) => Match;
    getTurn: (match: Match) => Color | null;
    applyCpuAction: (match: Match, action: { type: "placeStone"; position: Position }) => Match;
    applyHumanAction: (match: Match, action: { type: "placeStone"; position: Position }) => Match;
    resign: (match: Match) => Match;
  },
) {
  return createPracticeStorage<Match>(game, {
    snapshot({ id, humanSide, level, startedAtMs, entry, endReported, players, events }) {
      return {
        id,
        humanSide,
        level,
        startedAtMs,
        entry,
        endReported,
        players,
        moves: events.map((event) => (event.type === "place" ? event.position : "resigned")),
      };
    },
    restore(value, signal) {
      const metadata = readMatchMetadata(value);
      const humanSide = colors.find((color) => color === value.humanSide);
      const { players, moves } = value;
      if (!metadata || !humanSide || !isRecord(players) || !Array.isArray(moves)) return null;
      const ids = colors.map((color) => players[color]);
      if (!ids.every(isLocalId) || new Set(ids).size !== colors.length) return null;
      if (colors.length === 2 && metadata.mode !== "singles") return null;
      const seats = Object.fromEntries(colors.map((color, index) => [color, ids[index]])) as Record<
        Color,
        string
      >;

      signal?.throwIfAborted();
      let match = initializePracticeMatch({ ...metadata, humanSide }, seats);
      const size = match.state.board.length;
      for (const move of moves as unknown[]) {
        let next: Match;
        if (move === "resigned") {
          next = resign(match);
        } else {
          const position = readBoardPosition(move, size);
          if (!position) return null;
          const apply = getTurn(match) === humanSide ? applyHumanAction : applyCpuAction;
          next = apply(match, { type: "placeStone", position });
        }
        if (next === match) return null;
        match = next;
      }
      return match;
    },
  });
}
