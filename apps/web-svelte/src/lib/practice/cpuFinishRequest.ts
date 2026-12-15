import type { GameDefinition, GameTypes } from "@tetraboard/game-contract";
import type { GameId } from "@tetraboard/protocol/games";
import {
  createCpuActionHandler,
  type CpuActionRequest,
  type CpuActionResponse,
} from "./cpuActionRequest.ts";

export type StoneGameTypes = GameTypes & {
  state: { mode: string; board: readonly (readonly unknown[])[]; moveNumber: number };
  cpuLevel: 1 | 2;
};

type CpuFinishRequest<Game extends GameId, T extends StoneGameTypes> = Omit<
  CpuActionRequest<Game, T["state"], T["cpuLevel"]>,
  "level"
> & { finish: true; humanSide: T["seat"] };

type CpuFinishResponse<T extends StoneGameTypes> = {
  matchId: string;
  moveCount: number;
  finished: { state: T["state"]; events: readonly T["event"][] } | null;
};

export type StoneGameCpuRequest<Game extends GameId, T extends StoneGameTypes> =
  | CpuActionRequest<Game, T["state"], T["cpuLevel"]>
  | CpuFinishRequest<Game, T>;

export type StoneGameCpuResponse<T extends StoneGameTypes> =
  | CpuActionResponse<T["action"]>
  | CpuFinishResponse<T>;

export function createStoneGameCpuHandlers<T extends StoneGameTypes, Game extends GameId>(
  { catalog, cpu, rules }: Pick<GameDefinition<T, Game>, "catalog" | "cpu" | "rules">,
  hasHumanRank: (state: T["state"], humanSide: T["seat"]) => boolean,
) {
  const handleCpuActionRequest = createCpuActionHandler(
    catalog.id,
    (state: T["state"], level: T["cpuLevel"], random = Math.random) => {
      const turn = rules.getTurn(state);
      return turn === null ? null : cpu.chooseAction(state, turn, level, random);
    },
  );

  function finish(request: CpuFinishRequest<Game, T>, random: () => number) {
    let { state } = request;
    if (
      request.game !== catalog.id ||
      request.moveCount !== state.moveNumber ||
      state.mode !== "singles" ||
      rules.getTurn(state) === null ||
      !hasHumanRank(state, request.humanSide)
    )
      return null;

    // 1 手で空点が 1 つ減ります。リバーシの自動パスも着手の中で処理されます。
    const maxMoves = state.board.flat().filter((cell) => cell === null).length;
    const events: T["event"][] = [];
    for (let i = 0; i < maxMoves; i++) {
      const turn = rules.getTurn(state);
      if (turn === null) break;
      if (turn === request.humanSide) return null;
      const action = cpu.chooseAction(state, turn, 1, random);
      if (action === null) return null;
      const result = rules.applyAction(state, turn, action);
      if (!result.ok) return null;
      state = result.state;
      events.push(result.event);
    }
    return rules.getResult(state) === null ? null : { state, events };
  }

  function handleCpuRequest(
    request: StoneGameCpuRequest<Game, T>,
    random = Math.random,
  ): StoneGameCpuResponse<T> {
    return "finish" in request
      ? {
          matchId: request.matchId,
          moveCount: request.moveCount,
          finished: finish(request, random),
        }
      : handleCpuActionRequest(request, random);
  }

  return { handleCpuActionRequest, handleCpuRequest };
}
