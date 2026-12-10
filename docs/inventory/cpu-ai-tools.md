# CPU・AI・開発者向けツール

ブラウザ内の練習対局、サーバー上の CPU 席とレート戦の CPU 補充、外部 AI（Rust サービスと Cloudflare Containers）、開発者向けの対局参加 BOT とローカル AI 解析 widget が、今どう動くかをまとめます。ルームの進行そのものは [play.md](play.md)、各ゲームのルールは [games.md](games.md)、計測の集計は [admin-analytics.md](admin-analytics.md) にあります。

## 全体像: どの対局でどの CPU が指すか

| 対局の種類 | 指す CPU | 実行場所 |
| --- | --- | --- |
| 練習対局（ロビーの「CPUと遊ぶ」） | 各ゲームパッケージの TypeScript CPU（Lv1／Lv2） | ブラウザの Web Worker |
| 通常ルーム・大会（本番） | 同じ TypeScript CPU（Lv1／Lv2） | GameRoom Durable Object |
| 通常ルーム（開発環境） | 一部のゲームの Lv2（四人リバーシは Lv1 も）を外部 AI へ送る。下の「外部 AI を使う条件」 | AI Gateway → Container |
| レート戦の補充 CPU（4 ゲーム） | 外部 AI（Rust／やねうら王／Egaroucid）のプロファイル | AI Gateway → Container |
| 対局参加 BOT | ローカルの Rust 解析サービス（継続解析 v2） | 開発者の Mac |
| ローカル AI 解析 widget | 同じローカル Rust 解析サービス | 利用者の Mac |

- 五目並べと四人五目並べは、外部 AI もレート戦もありません。常に TypeScript CPU です。
- 外部 AI が使えないときは、どの経路でも合法手で代わりに指し、対局を止めません（下の「失敗時の代替」）。

- **根拠**: `apps/worker/src/adapters/room/ai/aiService.ts:17`、`apps/worker/wrangler.jsonc:84`、`apps/worker/wrangler.jsonc:182`、`apps/web/src/features/practice/practiceGames.ts:8`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: CPU の手を選ぶ関数は練習対局、GameRoom、外部 AI 失敗時の代替で共有しています。作り直しでも 1 か所のルール実装から呼び、画面側とサーバー側で別の CPU を持たないでください。

## 練習対局（ブラウザ内のローカル CPU 対局）

### 入口と対局の条件

- 6 ゲームすべてのロビーの「CPUと遊ぶ」から、レベル（Lv1／Lv2）と、4 人用ゲームではモード（シングルス／ダブルス）を選ぶダイアログを開きます。文言、フォーカス、閉じ方は `docs/specs/local-cpu-match.md:29` のとおりです。
- ダイアログの初期値は、そのタブで同じゲームで最後に選んだレベルとモードです。`sessionStorage` の `tetraboard:practice-options:{game}` に保存し、なければ Lv1・シングルスです。
- 「対局を始める」で `/games/{game}/practice` へ移ります。レベル、モード、入口（`entry: "lobby"`）は URL ではなく画面遷移の state で渡します。URL を直接開いたら Lv1・シングルスで新しい対局です。
- ダイアログを開いた時点（とアイドル時）に練習画面の部品を先読みします。
- サーバーにルーム、対局、ゲストアカウントを作りません。WebSocket を開きません。送るのは計測のイベントだけです。
- ゲームの設定は各ゲームのルーム作成時の既定値で固定です（四人将棋は三人攻撃禁止 ON、五目並べは禁手 ON）。持ち時間はなく、時計を出しません。
- 席と色は毎局ランダムです（自分を含む ID を Fisher–Yates で並べ替えて席に割り当てる）。ダブルスのチームもこの割り当てで決まります。CPU は全員同じレベルです。
- CPU の手は「手番の開始から最低 1 秒」と「考え終わった時刻」の遅いほうで確定します（オンラインのルームは 2 秒）。
- 引き分けの提案、チャット、スタンプ、観戦、CPU の追加・削除はありません。画面の作りは [screens.md](screens.md) にあります。
- 名前とアイコンは、ゲストでないログイン中のアカウントならプロフィールの名前とアイコン（なければプリセット画像）、それ以外は「プレイヤー」と仮アイコンです。CPU は「CPU 1」〜「CPU 3」、結果では「CPU Lv1」などと表示します。

- **根拠**: `apps/web/src/features/practice/practicePreferences.ts:19`、`apps/web/src/features/practice/PracticePage.tsx:26`、`apps/web/src/features/practice/localMatch.ts:70`、`apps/web/src/features/practice/usePractice.ts:67`、`apps/web/src/features/practice/practicePresentation.ts:11`、`apps/web/src/features/practice/fourShogiPracticeGame.ts:123`、`apps/web/src/features/lobby/LobbyView.tsx:32`、`packages/protocol/src/games.ts:75`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 練習対局は対局データをサーバーに一切残しません（開発者が 2026-12-08 に了承済み。`docs/adr/0018-practice-on-room-screen.md:86`）。CPU の最低待ちは練習 1 秒、オンライン 2 秒で違います。

### 進行と CPU の実行

- 進行は `GameDefinition` の上に載るゲーム共通の層（`createLocalMatch`）と、ゲームごとの対応表（`practiceGames`）でできています。人間の手は自分の手番のときだけ、CPU の手は CPU の手番のときだけ受け付けます。投了は自分の手番だけです。
- CPU はゲームごとに別ファイルのモジュール Web Worker で動かします。要求は `{ game, matchId, moveCount, state, level }`、応答は `{ matchId, moveCount, action }` です。局 ID と手数が今の要求と合わない応答は捨てます。新しい要求が来たら古い要求の Worker を終了します。
- Worker を作れない、またはエラーになったら、以後そのタブではメインスレッドで同じ関数を動的 import して呼びます。その読み込みにも失敗したら「CPUを読み込めませんでした。アプリが更新された可能性があります。」と「再読み込み」を出します。
- CPU が手を返さない、返した手を指せないときは「CPUが着手できませんでした。」と「再試行」を出します。自動では繰り返しません。
- 自分の順位が決まった後（シングルス）:
  - 四人将棋: 自分の脱落で `finishWithoutHumans` を呼び、その場で終局します。残った CPU は全員 1 位です。
  - 四人リバーシ・四人五目並べ: 残りの CPU の手を待ちなしで、レベルにかかわらず Lv1 で最後まで進め、全員の順位を出します。上限は空点の数の手数です。進めている間は「残りの対局を進めています…」を出します。
  - 2 人用: 自分の順位が決まった時点で終局です。
- ダブルスは誰か 1 人の脱落でチームの負けとして終局します。結果はチームの勝ち・負け・引き分けで、自分の順位は勝ちか引き分けなら 1、負けなら 2 として計測に送ります。

- **根拠**: `apps/web/src/features/practice/localMatch.ts:33`、`apps/web/src/features/practice/cpuClient.ts:14`、`apps/web/src/features/practice/cpuClient.ts:54`、`apps/web/src/features/practice/usePractice.ts:188`、`apps/web/src/features/practice/fourShogiPracticeGame.ts:31`、`apps/web/src/features/practice/cpuFinishRequest.ts:45`、`apps/web/src/features/practice/localMatch.ts:140`、`apps/web/src/features/practice/fourShogiCpuClient.ts:7`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: Lv2 の処理時間はスマートフォンで未計測です（`docs/adr/0018-practice-on-room-screen.md:91`）。四人リバーシの Lv2 は思考量上限 65,536 をブラウザでもそのまま使います。

### 保存と再開

- 同じタブで再読み込みしたときだけ続きから再開します。判定は「SPA 内の最初の表示」「`POP` 遷移」「Navigation Timing が `reload`」「URL がそのゲームの練習パス」の 4 つがそろうことです。それ以外は新しい対局です。
- 対局は `sessionStorage` の `tetraboard:practice:{game}` にゲームごとに 1 つ保存します（保存の版 3）。描画のたびに保存します。中身は局 ID、席、レベル、モード、開始時刻、入口、終了を送ったか、局面とイベントです。名前やアカウントは保存しません。
- 四人将棋だけは版 2（モードなし）をシングルスとして読みます。TB-298 の旧キー `tetraboard:four-shogi-practice` が残っていれば「続けられなかった」の扱いにし、退室時に消します。
- 読めないときは新しい対局を始め「前の対局を続けられなかったため、新しい対局を始めました。」を出します。保存できないときは対局を続け「このブラウザでは、再読み込みすると対局を続けられません。」を出します。
- 「退室」で保存を消します。

- **根拠**: `apps/web/src/features/practice/PracticePage.tsx:32`、`apps/web/src/features/practice/practiceStorage.ts:5`、`apps/web/src/features/practice/practiceStorage.ts:55`、`apps/web/src/features/practice/fourShogiPracticeStorage.ts:95`、`apps/web/src/features/practice/usePractice.ts:168`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 保存の形を変えるときは版を上げ、読めない保存は新しい対局にする決まりです。

### 計測

- 対局の開始で `local_cpu_match_started`（ゲーム、局 ID、レベル、入口、モード、CPU の人数）、終了で `local_cpu_match_ended` を 1 回だけ送ります。
- 終了は、順位が決まった完了（`result: "completed"`、順位と理由）か、途中の退室・やり直し（`result: "abandoned"`、理由 `left`／`restart`）です。手数は 10,000、長さは 24 時間で頭打ちにします。
- 入口は `direct`、`lobby`、`restart`、`rematch` と、旧トップボタンの `top_button` です。送り先と集計は [admin-analytics.md](admin-analytics.md) にあります。

- **根拠**: `apps/web/src/features/practice/practiceAnalytics.ts:5`、`apps/web/src/features/practice/usePractice.ts:89`、`packages/protocol/src/funnelEvents.ts:69`
- **区分**: Tetra 共通候補（計測）
- **引き継ぎの注意**: `top_button` は旧画面と Analytics Engine の保持期間（3 か月）のために残しています。削除は別タスクです（`docs/adr/0018-practice-on-room-screen.md:90`）。

## サーバーの CPU 席（通常ルーム・大会）

- ルームの CPU は Lv1（よわい）と Lv2（ふつう）です。ルームでの追加・削除・レベル変更の操作は [play.md](play.md) にあります。
- GameRoom が各ゲームパッケージの `cpu.chooseAction` を同期で呼び、手を保存し、次の Alarm で局 ID・更新番号・手番・期限を確かめてから適用します。
- 全ゲームで、手番の開始から最低 2,000 ms は手を確定しません（`cpuMoveDelayMs`）。計算時間も持ち時間に含みます。
- 本番は `AI_RATED_ONLY=true` なので、通常ルームと大会は外部 AI を使いません。

### ゲームごとの CPU の採用値（現在）

| ゲーム | Lv1 | Lv2 |
| --- | --- | --- |
| 四人将棋 | 合法手から一様ランダム | 多人数探索（Maxⁿ／αβ）。思考量上限 2,048 単位、最大深さ 6、根の候補幅 24 |
| 四人リバーシ | 合法手から一様ランダム | 多人数探索と終局予測。思考量上限 65,536、最大深さ 6、幅 6、キャッシュ 2,048、空き 6 マス以下は全読み |
| 将棋 | 合法手から一様ランダム | αβ の反復深化（深さ 1〜3）。思考量上限 512 |
| リバーシ | 合法手から一様ランダム | 2 手読みの評価（石数、角 25、辺 5、着手可能数 3） |
| 五目並べ・四人五目並べ | 石の近く（距離 2）からランダム | 完成・防御を優先し、幅 12、深さ 2、最大 156 局面 |

- 時計で探索を打ち切りません。上限は処理量だけです。評価の詳細は各ゲームのルール文書にあり、[games.md](games.md) がまとめます。

- **根拠**: `packages/contexts/room/src/use-cases/processDeadlines.ts:16`、`docs/specs/room.md:149`、`packages/four-shogi/src/cpuSearch.ts:71`、`packages/four-reversi/src/cpuSearch.ts:27`、`packages/shogi/src/cpu.ts:71`、`packages/shogi/src/cpu.ts:105`、`packages/reversi/src/cpu.ts:46`、`packages/gomoku/src/cpu.ts:16`、`packages/four-gomoku/src/cpu.ts:18`、`docs/rules/four-shogi.md:124`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: CPU の強さ（探索量、最低待ち時間）の変更は仕様の変更です（`docs/specs/room.md:57`）。保存した CPU の手は次の Alarm で検証してから適用する 2 段階を崩さないでください。

## 外部 AI を使う条件と失敗時の代替

### 使う条件

- 外部 AI を使えるのは、`AI_GATEWAY`（Service Binding）か `AI_SERVICE_URL` があり、`AI_SERVICE_TOKEN` が 32〜256 文字の ASCII のときです。`AI_SERVICE_URL` は https か localhost の http で、パスは `/` だけです。
- `AI_RATED_ONLY=true` なら、2 人用は専用ルーム（`matchmaking` に `rated: true` か `opponent` がある）、4 人用は `matchmaking.rated=true` の対局だけが対象です。旧四人リバーシのランダムマッチは対象外です。

| ゲーム | 外部 AI を使う CPU | 要求先 | 期限 |
| --- | --- | --- | --- |
| 四人将棋 | レート戦の補充 CPU だけ | `POST /v1/four-shogi/move` | 5 秒。1 回目は残りの 40%（最大 2 秒）、無応答・429・5xx なら期限内に 1 回再試行 |
| 四人リバーシ | シングルスで、脱落がまだないか、マッチング由来の対局の CPU | `POST /v1/move`（プロファイル指定時は `/v2/move`） | 10 秒（`AI_FOUR_REVERSI_TIMEOUT_MS`）。再試行 1 回 |
| 将棋 | `AI_SHOGI_ENABLED=true` のときの Lv2 | `POST /v1/shogi/move` | 5 秒 |
| リバーシ | `AI_REVERSI_ENABLED=true` のときの Lv2 | `POST /v1/reversi/move` | 5 秒 |

- 期限は `AI_SERVICE_TIMEOUT_MS`（100〜5,000、既定 5,000）と、持ち時間の期限の早いほうです。
- 応答の本文は 8,192 バイトまでです。要求 ID、局面リビジョン（局面から作る SHA-256）、エンジン版、プロファイルが要求と合わない応答は捨てます。
- 開発環境の通常ルームでは、将棋 Lv2 は既定 256 ノード（定跡なし）、リバーシ Lv2 は Egaroucid のレベル 4、四人リバーシは Lv1 をランダム、Lv2 を 1 手評価の Rust Agent に送ります。`AI_SERVICE_LEVEL2_PROFILE` と `AI_SERVICE_LEVEL2_LIMITS` を設定すると、四人リバーシの Lv2 を Rust の lv1〜lv5 プロファイルへ差し替えられます（開発用。プロファイルの予算は増やせません）。

- **根拠**: `apps/worker/src/adapters/room/ai/aiService.ts:17`、`apps/worker/src/adapters/room/ai/aiService.ts:28`、`apps/worker/src/adapters/room/ai/aiService.ts:40`、`apps/worker/src/adapters/room/ai/fourShogiAi.ts:76`、`apps/worker/src/adapters/room/ai/fourReversiAi.ts:155`、`apps/worker/src/adapters/room/games/four-reversi/cpu.ts:51`、`apps/worker/src/adapters/room/games/shogi/cpuAdapter.ts:47`、`apps/worker/src/adapters/room/ai/reversiExternalCpu.ts:24`、`packages/shogi/src/externalCpu.ts:53`、`apps/worker/src/adapters/room/ai/aiServiceProfiles.ts:80`、`apps/worker/wrangler.jsonc:84`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 外部 AI は候補手を返すだけです。合法性、手番、終局は GameRoom が確定します。秘密は `AI_SERVICE_TOKEN`（アプリと AI Gateway に同じ値）です。

### 失敗時の代替

- 要求の前に CPU 枠が取れていない、外部 AI が未設定、期限切れ、不正な応答のときは、外部 AI の手を使いません。
- 代わりの手は、四人将棋と四人リバーシが「合法手の先頭」、将棋とリバーシがそのゲームの内蔵 CPU の手です。
- 代わりの手を指したレート戦は、記録に `usedFallback: true`（リバーシは `aiFallback` も）を付け、レート計算の対象から外します。
- リバーシの補充 CPU の弱い 3 設定（mix25／50／75）は、手ごとに 25％／50％／75％ の確率で Egaroucid、それ以外は Lv1 のランダムで指します。これは代替ではなく設定どおりの動きです。

- **根拠**: `apps/worker/src/adapters/room/ai/externalCpu.ts:77`、`packages/four-shogi/src/externalCpu.ts:22`、`packages/four-reversi/src/externalCpu.ts:31`、`apps/worker/src/adapters/room/games/shogi/cpu.ts:55`、`apps/worker/src/adapters/room/games/four-shogi/cpu.ts:220`、`apps/worker/src/adapters/room/ai/reversiExternalCpu.ts:36`、`apps/worker/src/adapters/room/ai/reversiExternalCpu.ts:72`、`apps/worker/src/adapters/rating/eloPublication.ts:43`、`packages/contexts/rating/src/domain/skillMatch.ts:23`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 「代替手の局はレート対象外」はレートの公正さの決まりです。作り直しでも守ってください。

## レート戦の CPU 補充

- 人間の相手が見つからないとき、待ち始めから将棋・リバーシは 15 秒、四人リバーシ・四人将棋は 20 秒で CPU を補充します。4 人用は不足席をすべて CPU で埋めます。待機列の動きは [play.md](play.md) にあります。
- 強さの選び方:
  - 将棋・リバーシ: 一番古い待機者のレート（なければ初期値）に基準レートが最も近い設定を選びます。
  - 四人リバーシ・四人将棋: 認定済みの人間の μ の中央値（いなければ 25）に最も近い設定を選びます。
- CPU の基準値は固定で、人間側のレートだけを更新します。

| ゲーム | 設定（エンジン条件） | 基準 | 表示名 |
| --- | --- | --- | --- |
| 将棋 | やねうら王 material、64／128／256／512／1,024 ノード、1・2 手目は標準定跡 | 1,403／1,365／1,488／1,552／1,778 | ヤリ／フミ／ケイ／ギン／リュウ |
| リバーシ | Egaroucid 7.8.2。mix25／50／75（レベル 1 と Lv1 の混合）、レベル 1／2／4／8 | 1,297／1,490／1,748／2,109／2,385／2,650／3,003 | パチ／クルリ／カエシ／セキ／フチ／シメ／クロシロ |
| 四人将棋 | Rust 版 Lv3、作業量 4,096／16,384／65,536、各手 500 ms で打ち切り | μ 23.74／25／25.98（σ 1） | ヨツメ／シテン／カコイ（複数席は 1〜3 の番号付き） |
| 四人リバーシ | Rust lv1／lv2／lv3／lv5（lv4 は補充に使わない） | μ 11.63／22.45／25／29.14（σ 1） | コロ／カド／ヨミ／ノヴァ（lv4 はモンテ） |

- 四人リバーシの Rust プロファイルの予算: lv3 は MaxN 深さ 3・1,024 ノード、lv4 は MCTS 512 試行、lv5 は MCTS 2,048 試行（どちらも 65,536 ノード）です。
- `AI_WARMUP_ENABLED=true` で CPU がいるレート戦は、入室と並行して `POST /admin/warmup?game=...` で AI を起こします。1 回最大 8 秒、失敗したら 2 秒後に 1 回だけ再試行します。全員の接続と準備完了がそろってから 5 秒のカウントダウンを始めます。準備に失敗したら対局を始めずにルームを閉じます。
- レート戦の四人将棋と四人リバーシでは、人間がいなくなっても CPU が終局まで指します。

- **根拠**: `packages/protocol/src/matchmaking.ts:18`、`packages/protocol/src/matchmaking.ts:24`、`packages/contexts/matchmaking/src/domain/shogiCpuProfiles.ts:3`、`packages/contexts/matchmaking/src/domain/reversiCpuProfiles.ts:6`、`packages/contexts/matchmaking/src/domain/fourShogiSelection.ts:15`、`packages/contexts/matchmaking/src/domain/fourReversiSelection.ts:16`、`packages/contexts/matchmaking/src/domain/fourReversiSelection.ts:90`、`packages/protocol/src/ratedCpuNames.ts:3`、`packages/ai/configs/characters-v1.json:1`、`packages/ai/configs/profiles-v1.json:1`、`apps/worker/src/flows/matchmakingRoom/warmup.ts:10`、`apps/worker/src/flows/matchmakingRoom/prepareStorage.ts:40`、`apps/worker/src/adapters/room/games/four-shogi/cpuAdapter.ts:85`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 保存済みの対局はプロファイル ID と基準値で CPU を照合します。設定を変えるときは ID を変え、旧 ID も読めるようにしてください（将棋は旧 `-v1` を定跡なしで読みます。`packages/contexts/matchmaking/src/domain/shogiCpuProfiles.ts:30`）。表示名はプロファイルとの対応で決まり、保存済みの名前だけを CPU 名として出します（`packages/protocol/src/ratedCpuNames.ts:30`）。

## CPU 枠（CpuCapacity）

- 外部 AI の Container の負荷を抑えるため、ゲームごとの Durable Object（`CPU_CAPACITY`、名前はゲーム ID）で同時の CPU 枠を数えます。

| ゲーム | 同時対局 | CPU 席の合計 | 1 局の最大 |
| --- | --- | --- | --- |
| 将棋・リバーシ | 4 | 4 | 1 |
| 四人リバーシ・四人将棋 | 4 | 12 | 3 |

- 外部 AI の対象になる対局だけが、開始時に枠を予約します。取れなければ開始を断り、通常ルームでは「時間をおいて再度開始してください。」を出します（`cpu_capacity_full`）。レート戦では組み合わせを戻し、空きを待ちます。
- 予約はルームごとの連番で管理し、解放後に遅れて届いた予約は無効にします。RPC が 30 秒以内に確定しなければ Alarm で解放します。配備前から続く対局は、次の外部 AI 要求の前に枠を取り直します。
- レート戦の待機人数の表示には、空いている CPU 席の数を足します。

- **根拠**: `apps/worker/src/durableObjects/cpuCapacity.ts:3`、`apps/worker/src/adapters/room/cpuCapacity.ts:8`、`apps/worker/src/adapters/room/cpuCapacity.ts:52`、`apps/worker/src/adapters/room/startGame.ts:12`、`apps/web/src/features/room/useRoomTransport.ts:101`、`packages/contexts/matchmaking/src/use-cases/prepare.ts:35`、`packages/contexts/matchmaking/src/use-cases/status.ts:8`、`apps/worker/wrangler.jsonc:41`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 上限値は Container の `max_instances: 1` と同時処理数 4 に合わせた値です。Container の構成を変えるときは一緒に見直してください。

## AI コンテナ（packages/ai）

### 構成

- `packages/ai` は Rust の workspace です。

| crate | 役割 |
| --- | --- |
| `tetraboard-ai-engine` | 四人リバーシ（シングルス、脱落後を含む）と四人将棋のルール |
| `tetraboard-ai-agents` | ランダム、1 手評価、MaxN、MCTS、四人将棋 Lv3 などの Agent と設定 |
| `tetraboard-ai-benchmark` | 対戦の完走、席の回転、統計。較正と研究用 |
| `tetraboard-ai-server` | 公開用 `tetraboard-ai-server` とローカル用 `tetraboard-ai-local` の HTTP サーバー（Axum + Tokio） |

- 公開用サーバーの経路は `/health`（認証なし）、`/admin/warmup`、`/v1/move`、`/v2/move`、`/v1/four-shogi/move`、`/v1/shogi/move`、`/v1/reversi/move` です。認証は Bearer トークンです。同時処理数は `AI_SERVICE_CONCURRENCY`（1〜16）、待受は `AI_SERVICE_LISTEN`（既定 `127.0.0.1:3001`）です。
- 四人将棋は本文 256 KiB・イベント 1,600 件まで、各手 500 ms で協調停止します。将棋（やねうら王）とリバーシ（Egaroucid）は外部プロセスへの問い合わせを 4 秒で打ち切ります。将棋のノード数は 64／128／256／512／1,024 だけを受け付けます。
- イメージは 3 つです。`Dockerfile.four-reversi` は Rust サーバーだけ（四人リバーシと四人将棋で共用）、`Dockerfile` はやねうら王（固定コミット、material 評価、v4.73 の標準定跡）付き、`Dockerfile.reversi` は Egaroucid（固定コミット、評価ファイルの SHA-256 を確認）付きです。どれも uid 10001 で動き、エンジンのソースとライセンスをイメージに同梱します。
- このワークスペースはルートの `bun run check` に含まれず、`bun run check:ai` と CI の `ai` ジョブで検証します。

- **根拠**: `packages/ai/README.md:95`、`packages/ai/crates/server/src/lib.rs:148`、`packages/ai/crates/server/src/lib.rs:136`、`packages/ai/crates/server/src/main.rs:6`、`packages/ai/crates/server/src/four_shogi.rs:12`、`packages/ai/crates/server/src/shogi.rs:22`、`packages/ai/crates/server/src/shogi.rs:68`、`packages/ai/crates/server/src/reversi.rs:61`、`packages/ai/Dockerfile:1`、`packages/ai/Dockerfile.four-reversi:1`、`packages/ai/Dockerfile.reversi:1`、`packages/ai/README.md:138`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: やねうら王と Egaroucid は外部の GPL ソフトウェアです（ライセンス種別は未確認）。イメージにソースとライセンスを同梱する扱いを引き継いでください。四人リバーシの Rust ルールは TypeScript のルールと fixture で照合しています（`packages/ai/README.md:136`）。

### Cloudflare の構成と Worker からの呼び出し

- AI Gateway Worker を別に配備します。開発は `tetraboard-ai-dev`、本番は `tetraboard-ai-prod` です（既定の `tetraboard-ai-validation` は検証用で、lite 1 台）。
- 開発と本番は、4 つの Container クラスをそれぞれ `basic`・最大 1 台で持ちます。

| DO バインディング | クラス | イメージ | アイドル停止 | 環境変数 |
| --- | --- | --- | --- | --- |
| `AI_CONTAINER` | `AiContainer`（四人リバーシ、名前 `shared-v1`） | `Dockerfile.four-reversi` | 11 分（検証用は 10 秒） | 同時 4 |
| `FOUR_SHOGI_CONTAINER` | `FourShogiContainer`（`four-shogi-v1`） | `Dockerfile.four-reversi` | 11 分 | 同時 4 |
| `SHOGI_CONTAINER` | `ShogiContainer`（`shogi-v1`） | `Dockerfile` | 11 分 | やねうら王のパス |
| `REVERSI_CONTAINER` | `ReversiContainer`（`reversi-v1`） | `Dockerfile.reversi` | 11 分 | Egaroucid のパス |

- Container はインターネットに出られません。Gateway は `/health` だけ認証なしで返し、ほかはトークンを定数時間で比べます。パスと `game` クエリで Container を選びます。`AI_SHOGI_ENABLED` が true でなければ将棋は 404 です。
- アプリの Worker（`apps/worker/wrangler.jsonc`）には `containers` の設定はありません。`AI_GATEWAY` の Service Binding で本番は `tetraboard-ai-prod`、開発は `tetraboard-ai-dev` へつなぎます。ローカルは `AI_SERVICE_URL` と `AI_SERVICE_TOKEN`（`.dev.vars`）で直接つなぎます。
- アプリ側の環境変数: `AI_RATED_ONLY`（本番 true、開発 false）、`AI_SHOGI_ENABLED`、`AI_REVERSI_ENABLED`、`AI_WARMUP_ENABLED`（いずれも本番・開発 true）、`AI_SERVICE_TIMEOUT_MS=5000`、`AI_FOUR_REVERSI_TIMEOUT_MS=10000`、`FOUR_SHOGI_DIAGNOSTICS=true`。秘密は `AI_SERVICE_TOKEN` です。
- 配備は `packages/ai` の `deploy:cloud:development`／`deploy:cloud:production` で、アプリとは別です。本番の手順と公開後の確認は `docs/runbooks/deploy.md:136` にあり、[operations.md](operations.md) がまとめます。

- **根拠**: `packages/ai/cloudflare/wrangler.jsonc:1`、`packages/ai/cloudflare/src/index.ts:16`、`packages/ai/cloudflare/src/index.ts:62`、`packages/ai/cloudflare/src/access.ts:5`、`apps/worker/wrangler.jsonc:95`、`apps/worker/wrangler.jsonc:185`、`apps/worker/.dev.vars.example:19`、`packages/ai/package.json:14`、`docs/architecture.md:36`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: アイドル中もメモリとディスクが課金されます（`docs/runbooks/deploy.md:154`）。AI はアプリより先に配備し、更新前のアプリが使う API とプロファイルも受け付ける互換更新にする決まりです（`docs/runbooks/deploy.md:151`）。

## 対局参加 BOT（apps/player-bot）

- 開発者の Mac で動かす CLI です。四人将棋・四人リバーシのシングルスで、通常ルーム（参加か新規作成）、大会、レート戦に参加し、止めるまで連戦します。
- 1 回の起動で 1〜4 体（専用の登録アカウント）を動かします。接続先は https の origin か、http の localhost／127.0.0.1 です。接続先とゲームの既定値はありません。
- 認証は、ブラウザで取ったセッション Cookie（`__Secure-tetraboard-2026.session_token`）を非表示入力で取り込みます。保存先は `~/Library/Application Support/TetraBoard Bot/`（`TETRABOARD_BOT_HOME` で変更可、ディレクトリ 0700・ファイル 0600）で、Cookie、待機の操作 ID、ルームの参加資格を保存します。
- 本番とは普通の利用者と同じ公開 API（アカウント、規約、ルーム作成・参加・退室、WebSocket、マッチング、大会、四人将棋の `analysis-replay`）でつながります。サーバー側に BOT を区別する仕組みはありません。BOT の対局もレート、戦績、大会の集計に入ります。
- 手番ごとに、受信から 5〜18 秒（ランダム）まで BOT 専用のローカル Rust プロセス（`tetraboard-ai-local --port 0`）の継続解析 v2 で探索します。上限は「サーバーの手番期限 − 1 秒」です。有効な候補がなければ合法手の先頭を指し、ログに残します。
- 新規作成の既定は 5 分＋秒読み 30 秒、四人将棋は三人攻撃禁止 ON です。ルームは `quickPlay: false` で作ります。
- 停止、復帰、規約の再同意の扱いは `docs/specs/player-bot.md:23` のとおりです。

- **根拠**: `apps/player-bot/src/config.ts:4`、`apps/player-bot/src/config.ts:20`、`apps/player-bot/src/api.ts:15`、`apps/player-bot/src/store.ts:1`、`apps/player-bot/README.md:25`、`apps/player-bot/src/game.ts:68`、`apps/player-bot/src/ai.ts:65`、`apps/player-bot/src/session.ts:182`、`apps/player-bot/src/bot.ts:85`、`docs/specs/player-bot.md:1`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 実際にどれだけ使われているかは未確認です。Cookie 名、ルーム API、WebSocket のメッセージに直接依存するため、認証（Tetra ID）や API を変えると動かなくなります。大会参加者の了承はサービスの外で取る運用です（`docs/specs/player-bot.md:9`）。

## ローカル AI 解析 widget（apps/local-ai-widget）

- 四人リバーシ・四人将棋のシングルスの参加者向けの Chrome 拡張（Manifest V3、Chrome 120 以上、未公開・手動読み込み）です。自分の手番の候補手を最大 3 つ、盤の上に重ねて表示します。
- 対象ページは `https://tetraboard.net`、開発環境、`localhost:5173`、`127.0.0.1:5173` です。URL が `/rooms/{5 桁}` のページだけで動きます。練習対局では動きません。
- ページの `WebSocket` と `fetch` を差し替えてルームの状態を読み取ります（MAIN world のスクリプト）。盤の位置は `aria-label` の「四人将棋の盤面」「四人リバーシの盤面」と、マスのボタンの `aria-label`（「A1：…」）から求めます。
- 四人将棋は、進行中の棋譜を `GET /rooms/:id/rounds/:roundId/analysis-replay?instanceId=…&positionRevision=…` で取り、初期局面から再生して受信局面と照合します。この API は対局中のシングルスだけ返し、局面の版が違えば 409 です。認証はありません。
- 解析は Mac の loopback（既定 `127.0.0.1:3002`）の `tetraboard-ai-local` で行います。macOS では `setup:native` で Native Messaging の補助プログラム（`net.tetraboard.local_ai`）を登録し、widget から起動・停止・再起動できます。ローカルトークンは本番の秘密とは別です。
- 解析 API v2 は 1 件ずつ、進捗が 15 秒途絶えたら停止します。四人リバーシは木 65,536 ノードの MCTS、四人将棋は Lv3 を元にした上限なしの反復深化です。棋力は未測定です。
- 本番の Web やサーバーには配備しません。公開 CPU の設定は変えません。

- **根拠**: `apps/local-ai-widget/manifest.json:1`、`apps/local-ai-widget/src/model.ts:128`、`apps/local-ai-widget/src/bridge.ts:1`、`apps/local-ai-widget/src/overlay.ts:18`、`packages/protocol/src/rooms.ts:1375`、`apps/worker/src/routes/roomRoutes.ts:77`、`apps/worker/src/adapters/room/games/four-shogi/adapter.ts:57`、`packages/ai/crates/server/src/local_analysis.rs:117`、`apps/local-ai-widget/README.md:1`、`README.md:280`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 利用状況は未確認です。画面の `aria-label`、URL の形、WebSocket と API の形に直接依存するので、SvelteKit で作り直すと動かなくなります。続けるなら、依存している表示とメッセージを契約として残すか、widget を作り直す判断が要ります。AI 助言を使ってよいかは対局・大会ごとの取り決めに任せています（`README.md:282`）。

## 食い違い・未決・見直し候補

### docs と実装の食い違い

- 練習対局の仕様は「状態: 実装前」、ADR 0018 は「提案」のままです。実際には TB-301 の PR #633・#634 で 6 ゲームとも実装済みです。`docs/specs/local-cpu-match.md:5`、`docs/adr/0018-practice-on-room-screen.md:3` ／ `apps/web/src/features/practice/practiceGames.ts:8`、`apps/web/src/app/router.tsx:106`
- ADR 0018 は「`quickPlay` は player-bot が使う」と書いていますが、player-bot も画面も `quickPlay: false` しか送りません。サーバーの `quickPlay: true` の分岐を呼ぶ利用者はいません。`docs/adr/0018-practice-on-room-screen.md:11`、`docs/adr/0018-practice-on-room-screen.md:29` ／ `apps/player-bot/src/bot.ts:88`、`apps/web/src/features/lobby/useRoomEntry.ts:215`、`apps/worker/src/adapters/room/waitingRoomFactories.ts:31`
- 練習対局の名前とアイコンは「Google か Discord でログイン」と書いていますが、実装はゲストでない全アカウント（X ログインを含む）です。`docs/specs/local-cpu-match.md:59` ／ `apps/web/src/features/practice/practicePresentation.ts:12`
- ルームの仕様には「CPUと遊ぶ」の作成ダイアログで CPU レベルを選ぶ旧仕様が残っています。今は練習対局のダイアログです。`docs/specs/room.md:126` ／ `apps/web/src/features/lobby/PracticeLevelDialog.tsx:1`
- `packages/ai/README.md` は「本番 TetraBoard の接続は有効にしていません」と書いていますが、`develop` の設定では本番の `AI_GATEWAY` が `tetraboard-ai-prod` につながっています（実際に本番へ出ているかは未確認）。`packages/ai/README.md:142` ／ `apps/worker/wrangler.jsonc:95`
- アーキテクチャ文書の冒頭は AI の「ホスティングは未決定」「対象は四人リバーシ」としていますが、同じ文書の後半と実装は Cloudflare Containers で 4 ゲームです。`docs/architecture.md:10` ／ `docs/architecture.md:36`、`packages/ai/cloudflare/wrangler.jsonc:24`
- 開発用の四人リバーシの通常ルームで、CPU 枠が取れないまま外部 AI の対象になった手は、内蔵 Lv2 ではなく「合法手の先頭」になります。ルール文書は異常時の合法手の先頭への退避だけを書いており、枠不足の扱いは書かれていません。`docs/rules/four-reversi.md:61` ／ `apps/worker/src/adapters/room/games/four-reversi/cpuAdapter.ts:69`

### 未決

- スマートフォンでの練習対局の Lv2 の処理時間（特に四人リバーシの 65,536 単位と将棋）は未計測です。`docs/adr/0018-practice-on-room-screen.md:91`
- 計測イベントの水増しへの対策（1 ブラウザ 1 日あたりの上限）は実データを見て決める、とされたままです。`docs/adr/0017-local-cpu-match-in-browser.md:48`
- 四人将棋の補充 CPU の 65,536 設定の本採用と、公開用の基準レートは人間との混在対局で決める、とされています。今のコードは 3 設定とも使います。`docs/four-shogi-rated-match.md:88` ／ `packages/contexts/matchmaking/src/domain/fourShogiSelection.ts:15`
- 練習対局の新しい目標値（トップボタンの廃止で旧目標は測れない）は未定です。`docs/adr/0018-practice-on-room-screen.md:88`

### 見直し候補

- サーバーの `quickPlay: true`（CPU を入れて準備完了のホストを置く）分岐は呼び出し元がなく、消せる可能性があります。`apps/worker/src/adapters/room/waitingRoomFactories.ts:31`、`packages/protocol/src/rooms.ts:1049`
- `analysis-replay` は認証なしで、ルーム番号・instanceId・roundId が分かれば対局中の四人将棋の棋譜を取れます。観戦で見える情報と同じかを確かめ、作り直しでは参加者だけに絞るかを決めてください。`apps/worker/src/routes/roomRoutes.ts:77`
- CPU 枠の DO は、解放済みの番号 `released:{roomId}` を消しません。ルーム番号は 5 桁なので上限はありますが、増え続けます。`apps/worker/src/durableObjects/cpuCapacity.ts:54`
- 補充 CPU の名前とプロファイルの対応が、`packages/protocol`、`packages/contexts/matchmaking`、`packages/ai/configs` の 3 か所に分かれています。`packages/protocol/src/ratedCpuNames.ts:3`、`packages/contexts/matchmaking/src/domain/shogiCpuProfiles.ts:3`、`packages/ai/configs/characters-v1.json:1`
- 待機人数に空いている CPU 席を足す表示は、実際の人間の待機者数と違います。意図どおりかを作り直しで確かめてください。`packages/contexts/matchmaking/src/use-cases/status.ts:25`、`docs/four-shogi-rated-match.md:20`
- 対局参加 BOT はサーバーから普通の利用者と区別できず、レートと大会の集計に入ります。Tetra 共通の認証へ移すなら、BOT アカウントの扱い（表示、集計、規約）を決め直す必要があります。`docs/specs/player-bot.md:9`
