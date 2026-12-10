import {
  Suspense,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from "react";
import type { DailyPuzzleResultInput } from "@tetraboard/protocol/daily-puzzles";
import {
  checkPuzzleMove,
  startPuzzle,
  type DailyPuzzle,
  type DailyPuzzleGameId,
  type PuzzleAction,
  type PuzzleProgress,
  type PuzzleState,
} from "@tetraboard/daily-puzzle";
import { useReducedMotion } from "../../shared/useReducedMotion";
import { AppButton } from "../../shared/ui/AppButton";
import { AppDialog } from "../../shared/ui/AppDialog";
import { dailyPuzzleBoards } from "./dailyPuzzleBoards";
import {
  dailyPuzzleAnswer,
  immediatePuzzleState,
  type DailyPuzzleBoardProps,
} from "./dailyPuzzlePlay";
import { dailyPuzzleResultLabels } from "./dailyPuzzleRecord";

type Playback<Game extends DailyPuzzleGameId> = {
  frames: readonly PuzzleState<Game>[];
} & ({ type: "wrong" | "continue"; progress: PuzzleProgress<Game> } | { type: "solved" });

export function DailyPuzzlePanel<Game extends DailyPuzzleGameId>({
  puzzle,
  result,
  showWrongMove,
  onMoveChecked,
  onFinish,
}: {
  puzzle: DailyPuzzle<Game>;
  result: DailyPuzzleResultInput["result"] | undefined;
  showWrongMove: boolean;
  onMoveChecked: (wrong: boolean) => void;
  onFinish: (result: DailyPuzzleResultInput["result"]) => void;
}) {
  const [progress, setProgress] = useState(() => startPuzzle(puzzle));
  const [playback, setPlayback] = useState<Playback<Game> | null>(null);
  const [confirmation, setConfirmation] = useState(false);
  const [solvedState, setSolvedState] = useState<PuzzleState<Game> | null>(null);
  const [answerIndex, setAnswerIndex] = useState<number | null>(null);
  const inputLocked = useRef(false);
  const reducedMotion = useReducedMotion();
  const answer = useMemo(() => (result ? dailyPuzzleAnswer(puzzle) : null), [puzzle, result]);

  const advance = useEffectEvent((current: Playback<Game>) => {
    const [, ...remaining] = current.frames;
    if (remaining.length > 0) {
      setPlayback({ ...current, frames: remaining });
      return;
    }
    inputLocked.current = false;
    setPlayback(null);
    if (current.type === "solved") {
      setSolvedState(current.frames[0]);
      onFinish("cleared");
    } else {
      setProgress(current.progress);
    }
  });

  useEffect(() => {
    if (!playback || result) return;
    const timeout = window.setTimeout(
      () => advance(playback),
      playback.type === "wrong" ? 650 : reducedMotion ? 0 : 240,
    );
    return () => window.clearTimeout(timeout);
  }, [playback, reducedMotion, result]);

  function move(action: PuzzleAction<Game>) {
    if (result || inputLocked.current || confirmation) return false;
    const checked = checkPuzzleMove(puzzle, progress, action);
    if (checked.type === "illegal") return false;
    onMoveChecked(checked.type === "wrong");
    if (checked.type === "solved" && checked.replies.length === 0) {
      inputLocked.current = true;
      setSolvedState(checked.state);
      onFinish("cleared");
      return true;
    }
    inputLocked.current = true;
    if (checked.type === "wrong") {
      setPlayback({ ...checked, frames: [reducedMotion ? progress.state : checked.state] });
    } else if (checked.type === "continue" && checked.replies.length === 0) {
      inputLocked.current = false;
      setProgress(checked.progress);
    } else {
      const first =
        checked.type === "solved" ? immediatePuzzleState(puzzle, progress, action) : checked.state;
      setPlayback({ ...checked, frames: [first, ...checked.replies.map(({ state }) => state)] });
    }
    return true;
  }

  const solvedPreview = result === "cleared" ? solvedState : null;
  const index = answerIndex ?? (solvedPreview && answer ? answer.length - 1 : 0);
  // 別の手順で解いたときは、見直し用の手順の終点を見せてから1手ずつ戻します。
  const reviewingDifferentFinal = Boolean(
    answer &&
    answerIndex === null &&
    solvedPreview &&
    JSON.stringify(solvedPreview) !== JSON.stringify(answer.at(-1)),
  );
  const state = answer
    ? answerIndex === null && solvedPreview
      ? solvedPreview
      : answer[index]
    : (playback?.frames[0] ?? progress.state);
  const Board: ComponentType<DailyPuzzleBoardProps<Game>> = dailyPuzzleBoards[puzzle.game];

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] gap-2">
      <p className="m-0 px-1 text-sm font-semibold leading-6">{puzzle.prompt}</p>
      {/* 将棋では盤の上下にある持ち駒とその余白も、高さの計算に含めます。 */}
      <div className="relative grid min-h-0 min-w-0 [container-type:size] [--shogi-puzzle-width-cap:73cqw] [--shogi-compact-width:min(var(--shogi-puzzle-width-cap),max(0px,calc((100cqh_-_28px)_/_1.25)))] [@media(max-width:767px)]:[--shogi-puzzle-width-cap:100cqw]">
        <Suspense
          fallback={
            <p className="self-center text-center text-sm" role="status">
              盤を読み込んでいます…
            </p>
          }
        >
          <Board
            puzzle={puzzle}
            state={state}
            canPlay={!result && !playback && !confirmation}
            onMove={move}
          />
        </Suspense>
      </div>
      {result ? (
        <div className="grid gap-2">
          <p className="m-0 px-1 text-sm leading-6" role="status">
            <strong>{solvedPreview ? "正解！" : dailyPuzzleResultLabels[result]}</strong>
            {puzzle.explanation && <>　{puzzle.explanation}</>}
          </p>
          <div className="flex justify-center gap-2">
            <AppButton
              appearance="secondary"
              size="compact"
              isDisabled={index === 0}
              onPress={() => setAnswerIndex(reviewingDifferentFinal ? index : index - 1)}
            >
              前へ
            </AppButton>
            <AppButton
              appearance="secondary"
              size="compact"
              isDisabled={index === (answer?.length ?? 0) - 1}
              onPress={() => setAnswerIndex(index + 1)}
            >
              次へ
            </AppButton>
          </div>
        </div>
      ) : (
        <div className="grid justify-items-center">
          <p className="m-0 min-h-6 text-center text-sm text-muted" role="status">
            {showWrongMove && "ちがいます。最初の局面に戻します。"}
          </p>
          <AppButton
            appearance="secondary"
            size="compact"
            isDisabled={playback !== null}
            onPress={() => setConfirmation(true)}
          >
            降参して答えを見る
          </AppButton>
        </div>
      )}
      {confirmation && !result && (
        <AppDialog
          title="降参して答えを見る"
          size="compact"
          onClose={() => setConfirmation(false)}
          footer={
            <div className="flex w-full justify-end gap-2">
              <AppButton appearance="secondary" onPress={() => setConfirmation(false)}>
                キャンセル
              </AppButton>
              <AppButton
                appearance="danger"
                onPress={() => {
                  setConfirmation(false);
                  onFinish("gave_up");
                }}
              >
                答えを見る
              </AppButton>
            </div>
          }
        >
          <p>答えを見ると、この問題は降参になります。</p>
        </AppDialog>
      )}
    </div>
  );
}
