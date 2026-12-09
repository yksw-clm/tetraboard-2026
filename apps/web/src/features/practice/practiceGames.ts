import { fourGomokuPractice } from "./fourGomokuPracticeGame";
import { fourReversiPractice } from "./fourReversiPracticeGame";
import { fourShogiPractice } from "./fourShogiPracticeGame";
import { gomokuPractice } from "./gomokuPracticeGame";
import { reversiPractice } from "./reversiPracticeGame";
import { shogiPractice } from "./shogiPracticeGame";

export const practiceGames = {
  "four-shogi": fourShogiPractice,
  "four-reversi": fourReversiPractice,
  "four-gomoku": fourGomokuPractice,
  gomoku: gomokuPractice,
  reversi: reversiPractice,
  shogi: shogiPractice,
};
