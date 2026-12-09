import {
  checkPuzzleMove,
  dailyPuzzleRules,
  startPuzzle,
  validatePuzzle,
  type DailyPuzzle,
} from "../src";
import { fourShogiPuzzle, placeStone, reversiPuzzle, shogiPuzzle } from "../samples";

declare const puzzle: DailyPuzzle;
validatePuzzle(puzzle);
checkPuzzleMove(puzzle, startPuzzle(puzzle), puzzle.solution[0].move);

const shogiProgress = startPuzzle(shogiPuzzle);
checkPuzzleMove(shogiPuzzle, shogiProgress, shogiPuzzle.solution[0].move);
// @ts-expect-error 将棋に石を置く手は渡せません。
checkPuzzleMove(shogiPuzzle, shogiProgress, placeStone("A1"));
// @ts-expect-error 将棋の問題にリバーシの進捗は渡せません。
checkPuzzleMove(shogiPuzzle, startPuzzle(reversiPuzzle), shogiPuzzle.solution[0].move);
// @ts-expect-error 入玉宣言は盤上の手に含めません。
checkPuzzleMove(shogiPuzzle, shogiProgress, { type: "declaration" });
// @ts-expect-error 引き分け提案は盤上の手に含めません。
dailyPuzzleRules.shogi.play(shogiProgress.state, { type: "drawProposal", proposed: true });
const dropBishop = {
  type: "dropPiece",
  pieceKind: "bishop",
  to: { x: 0, y: 0 },
} as const;
// @ts-expect-error 四人将棋では角を打てません。
checkPuzzleMove(fourShogiPuzzle, startPuzzle(fourShogiPuzzle), dropBishop);
