import type { CpuLevel } from "@tetraboard/four-shogi/cpu";
import type { FourShogiAction } from "@tetraboard/four-shogi/game";
import { useEffect, useLayoutEffect, useState } from "react";
import { createUuid } from "../../shared/createUuid";
import { roomSounds, useSoundEffects } from "../../shared/soundEffects";
import { createCpuClient } from "./cpuClient";
import {
  applyCpuAction,
  applyHumanAction,
  createPracticeMatch,
  resign,
  type PracticeEntry,
} from "./fourShogiPracticeGame";
import { readPracticeMatch, savePracticeMatch } from "./practiceStorage";

const cpuDelayMs = 1000;

function startMatch(level: CpuLevel = 1, entry: PracticeEntry = "direct") {
  return createPracticeMatch({
    level,
    entry,
    random: Math.random,
    newId: createUuid,
    startedAtMs: Date.now(),
  });
}

export function useFourShogiPractice(
  resume: boolean,
  makeCpuClient: () => ReturnType<typeof createCpuClient> = createCpuClient,
) {
  const [match, setMatch] = useState(() => (resume ? null : startMatch()));
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const [cpuFailed, setCpuFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [cpu] = useState(makeCpuClient);
  useSoundEffects();
  useEffect(() => () => cpu.dispose(), [cpu]);

  useEffect(() => {
    if (!resume) return;
    const controller = new AbortController();
    void readPracticeMatch({ signal: controller.signal }).then(({ match, failed }) => {
      if (controller.signal.aborted) return;
      setRestoreFailed(failed);
      setMatch(match ?? startMatch());
    });
    return () => controller.abort();
  }, [resume]);

  useLayoutEffect(() => {
    if (!match || leaving) return;
    const saved = savePracticeMatch(match);
    setStorageFailed(!saved);
  }, [leaving, match]);

  useEffect(() => {
    if (!match || leaving) return;
    const { state, humanSide } = match;
    if (state.status !== "playing" || state.turn === humanSide) return;
    const controller = new AbortController();
    const deadline = performance.now() + cpuDelayMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function fail() {
      if (!controller.signal.aborted) setCpuFailed(true);
    }
    void cpu
      .chooseCpuAction(
        { matchId: match.id, moveCount: state.moveNumber, state, level: match.level },
        controller.signal,
      )
      .then((action) => {
        if (controller.signal.aborted) return;
        // 進行層は合法手のない席を着手時に脱落させるため、ここで手がなければ再試行を案内します。
        if (action === null) return fail();
        timer = setTimeout(
          () => {
            if (controller.signal.aborted) return;
            const next = applyCpuAction(match, action);
            if (next === match) return fail();
            setMatch((current) => (current === match ? next : current));
            roomSounds.play(next.state.status === "finished" ? ["put", "end"] : ["put"]);
          },
          Math.max(0, Math.ceil(deadline - performance.now())),
        );
      }, fail);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [attempt, cpu, leaving, match]);

  if (!match) return null;
  const canPlay =
    !leaving && match.state.status === "playing" && match.state.turn === match.humanSide;
  return {
    match,
    canPlay,
    restoreFailed,
    storageFailed,
    cpuFailed,
    leave() {
      setLeaving(true);
    },
    retryCpu() {
      setCpuFailed(false);
      setAttempt((value) => value + 1);
    },
    handleShogiAction(action: FourShogiAction) {
      const next = applyHumanAction(match, action);
      if (next === match) return false;
      setMatch(next);
      roomSounds.play(next.state.status === "finished" ? ["put", "end"] : ["put"]);
      return true;
    },
    handleResignClick() {
      const next = resign(match);
      if (next === match) return;
      setMatch(next);
      roomSounds.play(["end"]);
    },
    start(level: CpuLevel, entry: "rematch" | "restart") {
      setCpuFailed(false);
      setMatch(startMatch(level, entry));
      roomSounds.play(["start"]);
    },
  };
}
