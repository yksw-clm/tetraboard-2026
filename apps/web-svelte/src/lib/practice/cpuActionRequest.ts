import type { GameId } from "@tetraboard/protocol/games";

export type CpuActionRequest<Game extends GameId, State, Level> = Readonly<{
  game: Game;
  matchId: string;
  moveCount: number;
  state: State;
  level: Level;
}>;

export type CpuActionResponse<Action> = Readonly<{
  matchId: string;
  moveCount: number;
  action: Action | null;
}>;

export function createCpuActionHandler<Game extends GameId, State, Level, Action>(
  game: Game,
  chooseAction: (state: State, level: Level, random?: () => number) => Action | null,
) {
  return (
    request: CpuActionRequest<Game, State, Level>,
    random?: () => number,
  ): CpuActionResponse<Action> => ({
    matchId: request.matchId,
    moveCount: request.moveCount,
    action: request.game === game ? chooseAction(request.state, request.level, random) : null,
  });
}
