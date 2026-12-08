import type { GameId } from "@tetraboard/protocol/games";
import type { CpuActionRequest, CpuActionResponse } from "./cpuActionRequest";
import { createCpuRequestClient } from "./cpuClient";
import type { StoneGameCpuRequest, StoneGameCpuResponse, StoneGameTypes } from "./cpuFinishRequest";
import type { LocalMatch } from "./localMatch";

export function createStoneGameCpuClient<Game extends GameId, T extends StoneGameTypes>(
  createWorker: () => Worker,
  loadMainThread: () => Promise<{
    handleCpuActionRequest: (
      request: CpuActionRequest<Game, T["state"], T["cpuLevel"]>,
    ) => CpuActionResponse<T["action"]>;
  }>,
) {
  const { requestCpu, dispose } = createCpuRequestClient<
    StoneGameCpuRequest<Game, T>,
    StoneGameCpuResponse<T>
  >(createWorker, (request) => {
    // 残りの対局はまとめて計算するため、メインスレッドでの代替実行は行いません。
    if ("finish" in request) return null;
    return loadMainThread().then(({ handleCpuActionRequest }) => {
      return () => handleCpuActionRequest(request);
    });
  });

  return {
    async chooseCpuAction(
      request: CpuActionRequest<Game, T["state"], T["cpuLevel"]>,
      signal?: AbortSignal,
    ) {
      const response = await requestCpu(request, signal);
      return response && "action" in response ? response.action : null;
    },
    async finishCpuMatch<Details extends object>(
      match: LocalMatch<T, Game, Details>,
      signal?: AbortSignal,
    ): Promise<LocalMatch<T, Game, Details> | null> {
      const { id, game, state, humanSide } = match;
      const response = await requestCpu(
        { game, matchId: id, moveCount: state.moveNumber, state, humanSide, finish: true },
        signal,
        { workerOnly: true },
      );
      if (!response || !("finished" in response) || !response.finished) return null;
      return {
        ...match,
        state: response.finished.state,
        events: [...match.events, ...response.finished.events],
      };
    },
    dispose,
  };
}
