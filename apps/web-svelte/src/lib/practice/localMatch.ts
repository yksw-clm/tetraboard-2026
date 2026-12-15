import type { GameDefinition, GameTransition, GameTypes } from "@tetraboard/game-contract";
import type { RoomMode } from "@tetraboard/protocol";
import type { LocalCpuMatchEntry } from "@tetraboard/protocol/funnel-events";
import { gameCatalog, type GameId } from "@tetraboard/protocol/games";

export type LocalMatchMetadata<T extends GameTypes> = Readonly<{
  id: string;
  humanSide: T["seat"];
  level: T["cpuLevel"];
  mode: RoomMode;
  startedAtMs: number;
  entry: LocalCpuMatchEntry;
  endReported: boolean;
}>;

export type LocalMatch<T extends GameTypes, Id extends GameId, Details> = LocalMatchMetadata<T> &
  Readonly<{
    game: Id;
    state: T["state"];
    events: readonly T["event"][];
  }> &
  Readonly<Details>;

type LocalMatchOptions<T extends GameTypes> = {
  level?: T["cpuLevel"];
  mode?: RoomMode;
  random: () => number;
  newId: () => string;
  startedAtMs: number;
  entry?: LocalCpuMatchEntry;
};

export function createLocalMatch<T extends GameTypes, Id extends GameId, Details extends object>(
  {
    catalog,
    rules,
  }: {
    catalog: Pick<GameDefinition<T, Id>["catalog"], "id" | "seats">;
    rules: GameDefinition<T, Id>["rules"];
  },
  adapter: {
    defaultLevel: T["cpuLevel"];
    createSettings: (players: Record<T["seat"], string>, mode: RoomMode) => T["settings"];
    initialDetails: (settings: T["settings"]) => Details;
    history?: (match: LocalMatch<T, Id, Details>) => T["history"];
    afterTransition: (
      match: LocalMatch<T, Id, Details>,
      state: T["state"],
    ) => { state: T["state"]; details: Details };
  },
) {
  type Match = LocalMatch<T, Id, Details>;

  function initializePracticeMatch(
    metadata: LocalMatchMetadata<T>,
    players: Record<T["seat"], string>,
  ): Match {
    if (metadata.mode === "doubles" && !gameCatalog[catalog.id].hasModes)
      throw new TypeError("このゲームではダブルスを選べません。");
    const settings = adapter.createSettings(players, metadata.mode);
    return {
      ...adapter.initialDetails(settings),
      ...metadata,
      game: catalog.id,
      state: rules.createInitialState(settings),
      events: [],
    };
  }

  function createPracticeMatch({
    level = adapter.defaultLevel,
    mode = "singles",
    random,
    newId,
    startedAtMs,
    entry = "direct",
  }: LocalMatchOptions<T>): Match {
    const id = newId();
    const playerIds = catalog.seats.map(() => newId());
    const humanId = playerIds[0]!;
    for (let index = playerIds.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [playerIds[index], playerIds[other]] = [playerIds[other]!, playerIds[index]!];
    }
    const humanSide = catalog.seats[playerIds.indexOf(humanId)]!;
    const players = Object.fromEntries(
      catalog.seats.map((seat, index) => [seat, playerIds[index]]),
    ) as Record<T["seat"], string>;
    return initializePracticeMatch(
      { id, humanSide, level, mode, startedAtMs, entry, endReported: false },
      players,
    );
  }

  function advance(match: Match, transition: GameTransition<T["state"], T["event"]>): Match {
    const { state, details } = adapter.afterTransition(match, transition.state);
    return { ...match, ...details, state, events: [...match.events, transition.event] };
  }

  function applyMove(
    match: Match,
    seat: T["seat"],
    action: T["action"],
    history = adapter.history?.(match),
  ): Match {
    const result = rules.applyAction(match.state, seat, action, history);
    return result.ok ? advance(match, result) : match;
  }

  function getTurn(match: Match): T["seat"] | null {
    return rules.getTurn(match.state);
  }

  function applyHumanAction(match: Match, action: T["action"], history?: T["history"]): Match {
    if (getTurn(match) !== match.humanSide) return match;
    return applyMove(match, match.humanSide, action, history);
  }

  function applyCpuAction(match: Match, action: T["action"], history?: T["history"]): Match {
    const turn = getTurn(match);
    if (turn === null || turn === match.humanSide) return match;
    return applyMove(match, turn, action, history);
  }

  function resign(match: Match, history = adapter.history?.(match)): Match {
    if (getTurn(match) !== match.humanSide) return match;
    return advance(match, rules.eliminateSeat(match.state, match.humanSide, "resigned", history));
  }

  return {
    createPracticeMatch,
    initializePracticeMatch,
    getTurn,
    applyHumanAction,
    applyCpuAction,
    resign,
  };
}

export function doublesRank<Team extends string>(winner: Team | null, humanTeam: Team): 1 | 2 {
  return winner === null || winner === humanTeam ? 1 : 2;
}
