export const boardPreviewSets = [
  {
    game: "将棋",
    sets: [
      { id: "shogi-futamoji", name: "二文字" },
      { id: "shogi-dark", name: "ダーク" },
    ],
  },
  {
    game: "リバーシ",
    sets: [
      { id: "reversi-walnut", name: "ウォールナット" },
      { id: "reversi-slate", name: "スレート" },
    ],
  },
  {
    game: "五目並べ",
    sets: [
      { id: "gomoku-celadon", name: "青磁" },
      { id: "gomoku-indigo", name: "夜藍" },
    ],
  },
] as const;
