type LobbyQuestion = { question: string; answer: string };

const playWithFriend: LobbyQuestion = {
  question: "友達と2人で遊ぶには？",
  answer:
    "ロビー上部の「公開ルームを作る」から部屋を作り、招待URLを友達へ送ります。友達がブラウザで開いて参加し、2人が準備完了になったらホストが「対局開始」を押します。アカウントの登録は要りません。",
};

const browserPlayQuestions: readonly LobbyQuestion[] = [
  {
    question: "ダウンロードなしで遊べますか？",
    answer: "はい。スマホやPCのWebブラウザで、アプリのダウンロードやユーザー登録なしで遊べます。",
  },
  {
    question: "ひとりでも（CPUと）遊べますか？",
    answer:
      "はい。ロビーで「CPUと遊ぶ」を押してレベルを選び、「対局を始める」を押すと、CPUとの練習対局が始まります。練習対局は記録されません。",
  },
];

export const lobbyQuestions = {
  shogi: [
    playWithFriend,
    {
      question: "CPUの強さは選べる？",
      answer:
        "通常ルームでは、CPUのレベルをLv1とLv2から選べます。Lv1は指せる手からランダムに選び、Lv2は駒の価値や玉の安全を考えて指します。",
    },
    {
      question: "引き分けになるのはどんなとき？",
      answer:
        "千日手、双方24点以上の持将棋、24〜30点の入玉宣言、500手に達したときは引き分けです。連続王手の千日手と、条件を満たさない入玉宣言は負けになります。",
    },
    ...browserPlayQuestions,
  ],
};
