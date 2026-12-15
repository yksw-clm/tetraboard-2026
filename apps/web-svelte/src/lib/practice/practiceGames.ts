import { fourGomokuPractice } from "./fourGomokuPracticeGame.ts";
import { fourReversiPractice } from "./fourReversiPracticeGame.ts";
import { gomokuPractice } from "./gomokuPracticeGame.ts";
import { reversiPractice } from "./reversiPracticeGame.ts";
import { shogiPractice } from "./shogiPracticeGame.ts";

export const practiceGames = {
  shogi: shogiPractice,
  "four-gomoku": fourGomokuPractice,
  "four-reversi": fourReversiPractice,
  gomoku: gomokuPractice,
  reversi: reversiPractice,
};
