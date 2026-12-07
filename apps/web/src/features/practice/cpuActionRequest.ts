import { chooseCpuAction, type CpuLevel } from "@tetraboard/four-shogi/cpu";
import type { FourShogiAction, FourShogiState } from "@tetraboard/four-shogi";

export type CpuActionRequest = Readonly<{
  matchId: string;
  moveCount: number;
  state: FourShogiState;
  level: CpuLevel;
}>;

export type CpuActionResponse = Pick<CpuActionRequest, "matchId" | "moveCount"> & {
  action: FourShogiAction | null;
};

export function handleCpuActionRequest(
  { matchId, moveCount, state, level }: CpuActionRequest,
  random?: () => number,
): CpuActionResponse {
  return { matchId, moveCount, action: chooseCpuAction(state, level, random) };
}
