import { fourShogiCatalog } from "@tetraboard/four-shogi/catalog";
import {
  applyAction,
  createInitialState,
  type FourShogiAction,
  type FourShogiState,
  type Position,
  type Side,
} from "@tetraboard/four-shogi/game";

type ScriptedMove = Readonly<{ side: Side; action: FourShogiAction }>;
type Exercise = Readonly<{
  instruction: string;
  hint: string;
  action: FourShogiAction;
  cpuMoves: readonly ScriptedMove[];
  explanation: string;
}>;
type TutorialStep = Readonly<{
  id: string;
  title: string;
  description: string;
  preparation: readonly ScriptedMove[];
  highlights: readonly Readonly<{ label: string; squares: readonly Position[] }>[];
  exercises: readonly Exercise[];
}>;

const position = (square: string): Position => ({
  x: square.charCodeAt(0) - 65,
  y: Number(square[1]) - 1,
});
const move = (from: string, to: string): FourShogiAction => ({
  type: "movePiece",
  from: position(from),
  to: position(to),
  promote: false,
});
const scripted = (side: Side, from: string, to: string): ScriptedMove => ({
  side,
  action: move(from, to),
});

const preparation: readonly ScriptedMove[] = [
  scripted("south", "E7", "E6"),
  scripted("west", "A3", "B3"),
  scripted("north", "G1", "H2"),
  scripted("east", "I4", "H3"),
  scripted("south", "G9", "H8"),
  scripted("west", "A7", "B7"),
  scripted("north", "F1", "G1"),
  scripted("east", "G5", "F5"),
  scripted("south", "H8", "I7"),
  scripted("west", "A6", "A7"),
  scripted("north", "G1", "F1"),
  scripted("east", "H4", "G4"),
  scripted("south", "E8", "E7"),
  scripted("west", "A7", "A6"),
  scripted("north", "D1", "C2"),
  scripted("east", "H3", "H4"),
  scripted("south", "E7", "H7"),
  scripted("west", "C5", "D5"),
  scripted("north", "C2", "C3"),
  scripted("east", "I3", "H3"),
  scripted("south", "H7", "H6"),
  scripted("west", "B3", "C4"),
  scripted("north", "C3", "D3"),
  scripted("east", "F5", "E5"),
];

export const fourShogiTutorialSteps: readonly TutorialStep[] = [
  {
    id: "initial",
    title: "初期配置",
    description: "あなたは南です。4人が盤を囲み、それぞれ王と駒を持っています。",
    preparation: [],
    highlights: [
      {
        label: "あなた（南）の駒",
        squares: ["C9", "D9", "E9", "F9", "G9", "D8", "E8", "F8", "E7"].map(position),
      },
      { label: "4人の王", squares: ["E9", "A5", "E1", "I5"].map(position) },
    ],
    exercises: [
      {
        instruction: "中央の歩を1マス進めましょう。",
        hint: "飛車の前にある歩を前へ1マス動かします。",
        action: move("E7", "E6"),
        cpuMoves: [
          scripted("west", "C5", "D5"),
          scripted("north", "E3", "E4"),
          scripted("east", "G5", "F5"),
        ],
        explanation: "通常は南→西→北→東の順に手番が回ります。",
      },
    ],
  },
  {
    id: "check",
    title: "王手で手番が移る",
    description: "東の王に王手をかけ、次に誰が指すか見てみましょう。",
    preparation,
    highlights: [
      { label: "南の飛車", squares: [position("H6")] },
      { label: "東の王", squares: [position("I5")] },
    ],
    exercises: [
      {
        instruction: "飛車で東の飛車を取り、王手をかけましょう。",
        hint: "飛車を1マス上へ動かします。",
        action: move("H6", "H5"),
        cpuMoves: [scripted("east", "H4", "H5")],
        explanation:
          "王手を受けた人は、通常の順番を飛ばして応手を指します。東は金で飛車を取って王手を防ぎました。",
      },
    ],
  },
  {
    id: "mate",
    title: "撃破",
    description: "東の王を詰ませ、脱落した人の駒を取りましょう。",
    preparation,
    highlights: [
      { label: "南の飛車と銀", squares: [position("H6"), position("I7")] },
      { label: "東の王", squares: [position("I5")] },
    ],
    exercises: [
      {
        instruction: "飛車で東の金を取り、王を詰ませましょう。",
        hint: "銀に守られたマスへ飛車を動かします。",
        action: move("H6", "I6"),
        cpuMoves: [scripted("west", "A4", "A3"), scripted("north", "F1", "G1")],
        explanation:
          "東は詰んで脱落し、王は動かせず取れない裏王になります。西、北の順に手番が回ります。",
      },
      {
        instruction: "脱落した東の歩を取りましょう。",
        hint: "中央の南の歩を1マス前に進めます。",
        action: move("E6", "E5"),
        cpuMoves: [],
        explanation: "脱落した人の王以外の駒は利きを失い、取ると元の駒に戻って持ち駒になります。",
      },
    ],
  },
];

function applyScripted(state: FourShogiState, { side, action }: ScriptedMove): FourShogiState {
  const result = applyAction(state, side, action);
  if (!result.ok) throw new Error(`Invalid tutorial move: ${side} ${result.reason}`);
  return result.state;
}

export function createTutorialStepState(index: number): FourShogiState {
  const step = fourShogiTutorialSteps[index];
  if (!step) throw new RangeError("Invalid tutorial step");
  return step.preparation.reduce(
    applyScripted,
    createInitialState(fourShogiCatalog.defaultSettings),
  );
}

export type TutorialProgress = Readonly<{
  stepIndex: number;
  exerciseIndex: number;
  state: FourShogiState;
  pendingCpuMoves: readonly ScriptedMove[];
  stepComplete: boolean;
  complete: boolean;
}>;

export function restartTutorial(): TutorialProgress {
  return {
    stepIndex: 0,
    exerciseIndex: 0,
    state: createTutorialStepState(0),
    pendingCpuMoves: [],
    stepComplete: false,
    complete: false,
  };
}

export function tutorialHint(progress: TutorialProgress) {
  const exercise = fourShogiTutorialSteps[progress.stepIndex]!.exercises[progress.exerciseIndex]!;
  const action = exercise.action;
  return {
    text: exercise.hint,
    from: action.type === "movePiece" ? action.from : null,
    to: action.to,
  };
}

function sameAction(a: FourShogiAction, b: FourShogiAction): boolean {
  if (a.type !== b.type || a.to.x !== b.to.x || a.to.y !== b.to.y) return false;
  if (a.type === "movePiece" && b.type === "movePiece")
    return a.from.x === b.from.x && a.from.y === b.from.y && a.promote === b.promote;
  return a.type === "dropPiece" && b.type === "dropPiece" && a.pieceKind === b.pieceKind;
}

function finishExercise(progress: TutorialProgress): TutorialProgress {
  const last =
    progress.exerciseIndex === fourShogiTutorialSteps[progress.stepIndex]!.exercises.length - 1;
  return last
    ? {
        ...progress,
        stepComplete: true,
        complete: progress.stepIndex === fourShogiTutorialSteps.length - 1,
      }
    : { ...progress, exerciseIndex: progress.exerciseIndex + 1 };
}

export function playTutorialMove(progress: TutorialProgress, action: FourShogiAction) {
  const exercise = fourShogiTutorialSteps[progress.stepIndex]!.exercises[progress.exerciseIndex]!;
  if (
    progress.stepComplete ||
    progress.pendingCpuMoves.length ||
    !sameAction(action, exercise.action)
  )
    return { ok: false as const, progress, hint: tutorialHint(progress) };
  const state = applyScripted(progress.state, { side: "south", action });
  const next = { ...progress, state, pendingCpuMoves: [...exercise.cpuMoves] };
  return { ok: true as const, progress: next.pendingCpuMoves.length ? next : finishExercise(next) };
}

export function playTutorialCpuMove(progress: TutorialProgress): TutorialProgress {
  const [next, ...remaining] = progress.pendingCpuMoves;
  if (!next) return progress;
  const updated = {
    ...progress,
    state: applyScripted(progress.state, next),
    pendingCpuMoves: remaining,
  };
  return remaining.length ? updated : finishExercise(updated);
}

export function nextTutorialStep(progress: TutorialProgress): TutorialProgress {
  if (!progress.stepComplete || progress.complete) return progress;
  const stepIndex = progress.stepIndex + 1;
  return {
    stepIndex,
    exerciseIndex: 0,
    state: createTutorialStepState(stepIndex),
    pendingCpuMoves: [],
    stepComplete: false,
    complete: false,
  };
}
