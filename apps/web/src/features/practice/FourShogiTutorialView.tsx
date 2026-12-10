import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FourShogiAction } from "@tetraboard/four-shogi/game";
import { AppButton } from "../../shared/ui/AppButton";
import { sendFunnelEvent } from "../../shared/funnelEvents";
import { FourShogiRoomBoard } from "../room/FourShogiRoomBoard";
import { fourShogiPractice } from "./fourShogiPracticeGame";
import {
  fourShogiTutorialSteps,
  nextTutorialStep,
  playTutorialCpuMove,
  playTutorialMove,
  restartTutorial,
  tutorialHint,
} from "./fourShogiTutorial";

export default function FourShogiTutorialView({
  source,
  onExit,
  children,
}: {
  source: "auto" | "button";
  onExit: () => void;
  children: (content: { board: ReactNode; panel: ReactNode }) => ReactNode;
}) {
  const [progress, setProgress] = useState(restartTutorial);
  const [hint, setHint] = useState(false);
  const reported = useRef(false);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (source === "auto") {
      try {
        localStorage.setItem("tetraboard:four-shogi-tutorial:seen", "1");
      } catch {
        // 保存できなくても操作を続けます。
      }
    }
    sendFunnelEvent({ name: "tutorial_started", game: "four-shogi", source });
  }, [source]);
  useEffect(() => {
    if (!progress.pendingCpuMoves.length) return;
    const timer = setTimeout(() => setProgress(playTutorialCpuMove), 600);
    return () => clearTimeout(timer);
  }, [progress]);
  useEffect(() => {
    if (progress.complete && !reported.current) {
      reported.current = true;
      sendFunnelEvent({ name: "tutorial_completed", game: "four-shogi", source });
    }
  }, [progress.complete, source]);
  const step = fourShogiTutorialSteps[progress.stepIndex];
  const exercise = step.exercises[progress.exerciseIndex];
  const shownExplanation =
    progress.pendingCpuMoves.length || progress.stepComplete
      ? exercise.explanation
      : progress.exerciseIndex > 0
        ? step.exercises[progress.exerciseIndex - 1].explanation
        : null;
  const hintInfo = hint ? tutorialHint(progress) : null;
  const groups = hintInfo
    ? [{ label: "ヒント", squares: [hintInfo.from, hintInfo.to].filter((p) => p !== null) }]
    : progress.exerciseIndex === 0 && !progress.pendingCpuMoves.length && !progress.stepComplete
      ? step.highlights
      : [];
  const colors = hintInfo ? ["#a21caf"] : ["#075fc5", "#ae3a00"];
  const highlights = groups.flatMap((group, i) =>
    group.squares.map((square) => ({
      square,
      tone: hintInfo ? ("hint" as const) : i === 0 ? (0 as const) : (1 as const),
    })),
  );
  const room = fourShogiPractice.toRoomView(
    {
      id: "tutorial",
      game: "four-shogi",
      mode: progress.state.mode,
      humanSide: "south",
      state: progress.state,
      eliminatedHands: {},
      level: 1,
      startedAtMs: 0,
      entry: "direct",
      endReported: false,
      events: [],
    },
    { name: "あなた", avatarUrl: null },
  );
  function move(action: FourShogiAction) {
    const result = playTutorialMove(progress, action);
    if (!result.ok) {
      setHint(true);
      return false;
    }
    setHint(false);
    setProgress(result.progress);
    return true;
  }
  const status = (
    <section aria-label="遊び方" className="rounded-lg bg-surface p-2 text-xs sm:text-sm space-y-1">
      <h1 className="font-bold">
        {progress.stepIndex + 1} / {fourShogiTutorialSteps.length}　{step.title}
      </h1>
      <p>{step.description}</p>
      {!progress.stepComplete && <p>{exercise.instruction}</p>}
      {hintInfo && <p role="status">ヒント: {hintInfo.text}</p>}
      {shownExplanation && <p>{shownExplanation}</p>}
      {groups.length > 0 && (
        <p>
          {groups.map((group, i) => (
            <span key={group.label} className="mr-3">
              <span style={{ color: colors[i % colors.length] }}>■</span> {group.label}
            </span>
          ))}
        </p>
      )}
      <div className="flex gap-2">
        {progress.stepComplete && !progress.complete && (
          <AppButton
            size="compact"
            appearance="primary"
            onPress={() => {
              setProgress(nextTutorialStep);
              setHint(false);
            }}
          >
            次へ
          </AppButton>
        )}
        <AppButton size="compact" onPress={onExit}>
          {progress.complete ? "練習対局に戻る" : "スキップ"}
        </AppButton>
      </div>
    </section>
  );
  return children({
    board: (
      <FourShogiRoomBoard
        room={room}
        selfPlayerId={progress.state.players.south}
        game={progress.state}
        showReadyBadge={false}
        highlights={highlights}
        canPlay={!progress.stepComplete && !progress.pendingCpuMoves.length}
        onAction={move}
      />
    ),
    panel: status,
  });
}
