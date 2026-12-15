import type { GameId } from "@tetraboard/protocol/games";
import type { CpuActionRequest } from "./cpuActionRequest.ts";
import { createCpuRequestClient } from "./cpuClient.ts";
import type {
  StoneGameCpuRequest,
  StoneGameCpuResponse,
  StoneGameTypes,
} from "./cpuFinishRequest.ts";
import type { LocalMatch } from "./localMatch.ts";

export function createStoneGameCpuClient<Game extends GameId, T extends StoneGameTypes>(
  createWorker: () => Worker,
  loadMainThread: () => Promise<{
    handleCpuRequest: (request: StoneGameCpuRequest<Game, T>) => StoneGameCpuResponse<T>;
  }>,
) {
  // Worker を使えないときは、残りの対局を進める処理もメインスレッドで行います（数十 ms）。
  const { requestCpu, dispose } = createCpuRequestClient<
    StoneGameCpuRequest<Game, T>,
    StoneGameCpuResponse<T>
  >(createWorker, async () => (await loadMainThread()).handleCpuRequest);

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
      if (match.mode === "doubles") return null;
      const { id, game, state, humanSide } = match;
      const response = await requestCpu(
        { game, matchId: id, moveCount: state.moveNumber, state, humanSide, finish: true },
        signal,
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
