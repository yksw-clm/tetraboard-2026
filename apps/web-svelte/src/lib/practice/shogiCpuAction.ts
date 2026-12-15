import type { ShogiState } from "@tetraboard/shogi";
import { shogiDefinition, type ShogiTypes } from "@tetraboard/shogi/definition";
import { createCpuActionHandler } from "./cpuActionRequest.ts";

export const handleCpuActionRequest = createCpuActionHandler(
  "shogi",
  (state: ShogiState, level: ShogiTypes["cpuLevel"], random = Math.random) => {
    if (state.status === "finished") return null;
    const { repetitions, ...position } = state;
    // 探索中は対局の反復履歴を参照し、探索先で追加した局面だけをコピーします。
    const action = shogiDefinition.cpu.chooseAction(
      { ...position, repetitions: {} },
      position.turn,
      level,
      random,
      (key) => repetitions[key],
    );
    return action?.type === "drawProposal" ? null : action;
  },
);
