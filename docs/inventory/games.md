# ゲームのルールと実装の決まり

6 ゲーム（将棋・四人将棋・リバーシ・四人リバーシ・五目並べ・四人五目並べ）の盤、合法手、終局、時計、脱落、棋譜の決まりを、develop の 691195d8 時点の実装から棚卸しします。ルーム・観戦・レート・マッチング・履歴は [play.md](play.md)、CPU と AI は [cpu-ai-tools.md](cpu-ai-tools.md)、保存先の表は [data.md](data.md)、通信は [realtime.md](realtime.md) を参照します。

## 6 ゲーム共通

### ゲーム ID とカタログ

- ゲーム ID は `four-reversi`、`four-shogi`、`reversi`、`shogi`、`gomoku`、`four-gomoku` の 6 つで、この並びがゲーム選択の表示順です。既定ゲームは `four-reversi` です。集計用の `all` はゲーム ID に含めません。
- 軽量カタログは表示名、ロビーのパス（`/games/<id>`）、ランキングのパス（`/games/<id>/rankings`）、定員（2 か 4）、モード（シングルス／ダブルス）の有無を持ちます。モードがあるのは四人ゲーム 3 つだけです。
- 表示名は「四人リバーシ」「四人将棋」「リバーシ」「将棋」「四人五目並べ」「五目並べ」です。リバーシ 2 種だけ、別名付きで「リバーシ（オセロ）」「四人リバーシ（オセロ）」と表示する関数があります。
- 練習対局のパスは `/games/<id>/practice`、四人将棋のルール説明は `/games/four-shogi/rules` です。
- カタログには Zod・エンジン・CPU を入れません。検証スキーマは `gameSchemas.ts` に分けています。

- **根拠**: `packages/protocol/src/games.ts:2`、`packages/protocol/src/games.ts:24`、`packages/protocol/src/games.ts:69`、`packages/protocol/src/games.ts:74`、`packages/protocol/src/gameSchemas.ts:4`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: ゲーム ID の文字列は D1 の記録・ランキング・URL に入っているので変えません。表示順と既定ゲームが別に定義されている点に注意します。

### ゲーム契約（GameDefinition）

- 各エンジンのパッケージが `./definition` で `GameDefinition` を書き出し、Worker の登録表 1 つ（`Record<GameId, ...>` を満たす）にまとめます。登録漏れは型検査で失敗します。
- 契約は 4 部分です。
  - カタログ: `id`、席の並び（`seats`）、レート方式（`elo`／`skill`／`none`）、既定の設定。
  - ルール: `createInitialState`、`getTurn`、`applyAction`（任意で過去局面の検索 `history`）、`eliminateSeat`（理由は `resigned`／`left`／`timeout`／`disconnected`）、`getResult`。手番が要らない操作は `requiresTurn`、時計を止めない操作は `endsTurn` で表します。
  - CPU: 同期探索の `chooseAction(state, seat, level, random, history)`。外部 AI を使うゲーム（将棋・四人将棋・四人リバーシ）は `cpu.external`（局面キー、要求の本文、応答の解釈、予備の手）を実装します。
  - 再生: `replay(initial, events)` が各イベント適用後の状態を順に返します。
- 席の並び: 将棋 `south`／`north`、四人将棋 `south`／`west`／`north`／`east`、リバーシ・五目並べ `black`／`white`、四人リバーシ・四人五目並べ `black`／`white`／`red`／`blue`。
- レート方式の宣言: 将棋・リバーシは `elo`、四人将棋・四人リバーシは `skill`、五目並べ 2 種は `none`。
- 型の対応表 `GameTypeMap` がゲームごとの Room・Match・公開 Match・着手・ランキングの型を結びます。引分提案コマンドは将棋 2 種、入玉宣言コマンドは将棋だけに型で限定しています。

- **根拠**: `packages/game-contract/src/index.ts:1`、`packages/game-contract/src/index.ts:19`、`packages/game-contract/src/index.ts:34`、`packages/game-contract/src/index.ts:50`、`apps/worker/src/adapters/room/games/gameDefinitions.ts:27`、`packages/protocol/src/gameTypes.ts:27`、`packages/protocol/src/gameTypes.ts:83`、`docs/adr/0011-game-contract.md:33`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: カタログの `rating` は本番コードから参照されていません（レートの文脈が別に方式を決めます）。作り直しで契約を流用するなら、使われていない項目を整理します。

### サーバー側の進行と着手の検証

- 着手・投了・特殊操作はすべてサーバー（GameRoom の Durable Object）がエンジンで検証して確定します。クライアントの判定は表示用です。
- 着手コマンドは全ゲームで `roundId` と `positionRevision` が必須です。無いと `invalid_request` で拒否します。局面の版は受理のたびに 1 増えます。四人リバーシだけは、形の崩れた着手にも最新スナップショットを返します（`snapshotOnMalformedAction`）。
- 確認順は全ゲーム共通です: 状態（`game_not_started`／`game_finished`）→ 本人（`unauthorized`）→ 古い局面（`stale_position`、投了では照合しない）→ 時計（`time_expired`）→ 脱落（`already_eliminated`）→ 手番（`not_your_turn`）。手番の要らない操作（将棋の持将棋提案）は脱落と手番の確認を飛ばします。
- エンジンが拒否した着手は状態・手番・時計を変えず、反則負けにもしません。エラーは原則 `invalid_move`、引分提案・宣言の拒否は `invalid_request`、五目並べの禁手は理由別のコード（下記）です。
- 受理した操作は、CPU の保存ジョブを消し、版を進め、時計を進め、終局なら `finished` として結果保存へ渡します。
- 開始・再戦ごとに席（色・方向）を暗号論的乱数のシャッフルで割り当て直します。

- **根拠**: `packages/contexts/room/src/domain/checkGameCommand.ts:22`、`packages/contexts/room/src/use-cases/gameProgressCommands.ts:15`、`packages/contexts/room/src/use-cases/gameProgressFlow.ts:43`、`packages/contexts/room/src/use-cases/gameProgressRoom.ts:27`、`apps/worker/src/adapters/room/games/reversi/adapter.ts:25`、`apps/worker/src/adapters/room/games/four-reversi/adapter.ts:13`、`apps/worker/src/adapters/room/games/progressHelpers.ts:26`、`docs/specs/room.md:22`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 確認順はエラー表示の文言と結び付いています。順序を変えるとクライアントの案内が変わります。

### 時計（持ち時間と秒読み）

- 時計の種類は 1 つだけです。持ち時間（使い切り）と、持ち時間を使い切った後の毎手の秒読みです。フィッシャー（加算）はありません。秒読みの未使用分は持ち越しません。
- 期限は `手番開始時刻 + 残り持ち時間 + 秒読み` です。手番が終わると経過時間を残り持ち時間から引き（0 未満にしない）、次の手番の期限を計算し直します。手番が変わらず手番も終えない操作（引分提案など）では時計を変えません。リバーシで自動パスの結果同じ色へ戻るときは 1 手を終えた扱いで秒読みを戻します。
- 時間切れはサーバー時刻が期限以上になった時点です（`at >= turnExpiresAt`）。
- 通常ルームの選択肢は持ち時間「なし・1分・3分・5分・10分」、秒読み「なし・10秒・30秒」で、両方なしは拒否します。既定は 5分＋30秒です。全ゲーム共通のルーム設定です。
- レート戦と大会の時計は次のとおりです（詳細は [play.md](play.md)）。

| 対象 | 時計 |
| --- | --- |
| 将棋レート戦 | 10分切れ負け（認める版: 10分＋0、5分＋30秒） |
| リバーシレート戦 | 5分切れ負け（認める版: 5分＋0、3分＋0） |
| 四人リバーシ・四人将棋レート戦 | 持ち時間なし・秒読み30秒（認める版: 0＋30秒、3分＋0） |
| 旧ランダムマッチ（四人リバーシ） | 3分切れ負け |
| 大会（版1） | 四人将棋・持ち時間なし・秒読み30秒・三人攻撃禁止ON |
| 大会（版2） | 公開時の設定（四人リバーシ・四人五目並べ・四人将棋、シングルスのみ） |

- **根拠**: `packages/contexts/room/src/domain/clockCore.ts:14`、`packages/contexts/room/src/domain/clockCore.ts:50`、`apps/worker/src/adapters/room/clock.ts:23`、`packages/protocol/src/rooms.ts:80`、`packages/protocol/src/matchmaking.ts:3`、`packages/contexts/rating/src/domain/policy.ts:18`、`packages/protocol/src/tournaments.ts:7`、`packages/protocol/src/tournaments.ts:32`、`docs/specs/room.md:40`、`docs/specs/room.md:152`
- **区分**: Tetra 共通候補（対局の時計）
- **引き継ぎの注意**: 2 人用・4 人用・将棋用の時計の包み関数（`clock.ts`、`reversiClock.ts`、`shogiClock.ts`）は同じ `advanceTurnClock` を呼ぶだけです。待ち列のキー文字列（例 `four-shogi:singles:v1:180000:0:rated-v1`）は現在の時計と一致しない旧値ですが、復旧用の識別子なので変えないとコメントにあります。

### 投了・退室・切断・時間切れ

- 投了は全ゲームで自分の手番だけです。投了・対局中の退室・時間切れ・切断の復帰期限切れは、いずれも本人の「脱落」で、各ゲームの脱落規則に渡します。盤面は変えず、理由を棋譜に残します。
- 切断から 30 秒で復帰期限が切れます。期限の処理順は、早い期限が先、同時刻なら時間切れが先、切断どうしはプレイヤーの並び順です。1 件ずつ処理して選び直します。
- 既に脱落・勝ち抜けした席の切断は順位を変えず、期限だけ消します。
- CPU は手番開始から最低 2,000ms 待ってから着手を確定します。候補を保存して次の Alarm で局・版・手番・期限を再確認します。期限を越えたら時間切れが優先です。
- 人間がいなくなったルームは閉じます。例外は四人リバーシと四人将棋のレート戦で、CPU だけで終局まで続けます。四人将棋シングルス（大会を除く）は、生存する人間が 0 人になった時点で `no_humans` で終局します（下記）。

- **根拠**: `packages/contexts/room/src/use-cases/gameProgressFlow.ts:96`、`packages/contexts/room/src/use-cases/gameProgressFlow.ts:195`、`packages/contexts/room/src/use-cases/dueDeadline.ts:5`、`packages/contexts/room/src/use-cases/ports.ts:80`、`packages/contexts/room/src/use-cases/processDeadlines.ts:16`、`packages/contexts/room/src/use-cases/gameProgressCpu.ts:29`、`packages/contexts/room/src/use-cases/participants.ts:4`、`apps/worker/src/adapters/room/games/four-reversi/cpuAdapter.ts:87`、`apps/worker/src/adapters/room/games/four-shogi/cpuAdapter.ts:85`、`docs/specs/room.md:140`
- **区分**: Tetra 共通候補（対局ルームの共通進行）
- **引き継ぎの注意**: 将棋の CPU が人間の持将棋提案に同意するときだけ 2 秒待ちません（「食い違い」を参照）。

### CPU の有無

- 6 ゲームとも通常ルームで CPU Lv1／Lv2 を選べます（1 ルームに最大 3 体、名前は `CPU 1`〜`CPU 3`、追加時から準備完了）。レート戦の補充 CPU、外部 AI、練習対局（ブラウザ内で動くエンジンと CPU、サーバー検証なし）は [cpu-ai-tools.md](cpu-ai-tools.md) を参照します。
- CPU も人間と同じ合法手・時計・終局規則に従います。

- **根拠**: `packages/protocol/src/rooms.ts:56`、`apps/worker/src/adapters/room/games/settings.ts:53`、`apps/worker/src/adapters/room/games/cpuBase.ts:23`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### ゲームごとの設定と対局の種類

| ゲーム | 人数 | 盤 | モード | 待機中に変えられるゲーム設定（既定） | レート戦 | 大会 | 引分提案 | rulesVersion |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 将棋 | 2 | 9×9 | なし | なし | あり（Elo） | なし | 持将棋提案（点数裁定） | 1 |
| 四人将棋 | 4 | 9×9 | シングルス／ダブルス | 三人攻撃禁止（ON） | シングルスのみ | シングルスのみ | 合意引分（大会は不可） | 1 |
| リバーシ | 2 | 8×8 | なし | なし | あり（Elo） | なし | なし | なし |
| 四人リバーシ | 4 | 8×8 | シングルス／ダブルス | なし | シングルスのみ | シングルスのみ | なし | なし |
| 五目並べ | 2 | 15×15 | なし | 禁手ルール（ON） | なし | なし | なし | 1 |
| 四人五目並べ | 4 | 15×15 | シングルス／ダブルス | なし | なし | シングルスのみ | なし | 1 |

- モードと設定の変更は待機中のホストだけができ、実際に値が変わったら人間全員の準備を外します（CPU は準備のまま）。モード変更だけはシステムチャットに「対局形式が…に変更されました」を出します。対局中は変えられず、再戦は現在の設定を引き継ぎます。
- 開始時の設定（モード、三人攻撃禁止、禁手）をゲーム状態と棋譜に保存し、後の設定変更を過去の局に適用しません。

- **根拠**: `apps/worker/src/adapters/room/waitingRoomFactories.ts:20`、`apps/worker/src/adapters/room/waitingRoomFactories.ts:89`、`apps/worker/src/adapters/room/waitingRoomFactories.ts:140`、`apps/worker/src/adapters/room/games/settings.ts:16`、`apps/worker/src/adapters/room/games/gomoku/adapter.ts:15`、`apps/worker/src/adapters/room/games/four-shogi/progress.ts:221`、`apps/worker/src/adapters/room/games/base.ts:39`、`apps/worker/src/adapters/room/games/gomoku/adapter.ts:52`、`apps/worker/src/adapters/room/games/four-gomoku/adapter.ts:20`、`packages/protocol/src/matchmaking.ts:36`、`packages/protocol/src/tournaments.ts:32`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 三人攻撃禁止と禁手の変更はシステムチャットに出ません（モード変更とそろっていません）。

### 棋譜の保存形式と互換

- 将棋 2 種: 対局中は DO の SQLite に「最初の配席 + 受理したイベント列」を積みます（四人将棋は表名の接頭辞 `shogi_`、将棋は `standard_shogi_`）。千日手の出現回数も同じ SQLite に変更分だけ保存し、公開状態には載せません。ページは 100 イベントずつ返します。再生はエンジンで最初から再実行します。
- 石のゲーム 4 種: 対局中は DO の KV `round-replay` に `{id, initial, steps[{action, game(全盤面), passedColors?}]}` を積みます。D1 へ保存するときは `format: "events"`、`version: 1` のイベント形式に変換し、読むときにエンジンで再生して復元します。
- 五目並べ 2 種の再生（`replayV1`）と将棋 2 種の再生は、保存済みの途中局面・最終結果と全手で照合し、一致しなければ例外にします。リバーシ 2 種の再生は自動パスの色の並びも照合します。
- 規則の版 `rulesVersion: 1` を将棋 2 種と五目並べ 2 種の状態・棋譜に持ちます。リバーシ 2 種は版を持ちません。互換を壊すルール変更では再生版を追加する方針です。
- 旧データの補正: ルーム状態の版 0 を読むときに、将棋の引分提案欄、リバーシの局 ID・版、四人リバーシの脱落理由、四人五目並べの各色の最終手、四人将棋の三人攻撃で禁止された手の一覧を補います。現在の版は 2 です。

- **根拠**: `apps/worker/src/adapters/room/games/eventGameStore.ts:12`、`apps/worker/src/adapters/room/games/eventGameStore.ts:59`、`apps/worker/src/adapters/room/games/four-shogi/store.ts:11`、`apps/worker/src/adapters/room/games/reversi/progressStore.ts:117`、`apps/worker/src/adapters/record/eventRecord.ts:4`、`apps/worker/src/adapters/record/snapshotMatchEvents.ts:43`、`packages/gomoku/src/replay.ts:38`、`packages/four-gomoku/src/replay.ts:42`、`packages/reversi/src/rules.ts:71`、`apps/worker/src/adapters/room/roomStateVersion.ts:6`、`apps/worker/src/adapters/room/legacyRoomMigrations.ts:11`、`packages/contexts/room/src/domain/normalizeLegacyShogiState.ts:3`、`docs/adr/0011-game-contract.md:78`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 保存済み棋譜は「エンジンで再生して一致すること」が読み取りの前提です。ルール判定を少しでも変えると過去の棋譜が読めなくなるので、移植ではエンジンの判定を変えず、変えるなら版を分けます。四人将棋の SQLite 表が接頭辞 `shogi_` なのは歴史的な名前です。

## 将棋（shogi）

正本は `docs/rules/shogi.md` です。

### 盤・初期配置・手番

- 平手 9×9、各 20 枚。駒落ち・モードはありません。先手 `south`（下）、後手 `north`。基準座標は左上 A1 = `{x:0,y:0}`、右下 I9 = `{x:8,y:8}` です。
- 開始・再戦ごとに先後を抽選し、先手から交互に指します。
- 状態は配席、盤、持ち駒（飛・角・金・銀・桂・香・歩の 7 種）、脱落、持将棋提案、駒 ID の採番、手数、直前手、千日手の記録、各側の「王手でない着手」の累積数を持ちます。

- **根拠**: `packages/shogi/src/types.ts:1`、`packages/shogi/src/types.ts:45`、`packages/shogi/src/index.ts:30`、`apps/worker/src/adapters/room/games/shogi/progressStore.ts:80`、`docs/rules/shogi.md:7`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### 合法手と禁止手

- 移動元か移動先が敵陣 3 段なら飛・角・銀・桂・香・歩は成れます。歩・香の最終段、桂の最後の 2 段への移動は成りが必須（`promotion_required`）で、その段へは打てません（`dead_end_piece`）。
- 二歩（`nifu`）、打ち歩詰め（`pawn_drop_mate`）、王手放置・自王を利きへ動かす手（`self_check`）、王を取る手を拒否します。突き歩詰めは許します。
- 着手の受理で持将棋提案を全部消します。

- **根拠**: `packages/shogi/src/board.ts:34`、`packages/shogi/src/moves.ts:29`、`packages/shogi/src/moves.ts:65`、`packages/shogi/src/moves.ts:79`、`packages/shogi/src/moves.ts:91`、`packages/shogi/src/moves.ts:114`、`packages/shogi/src/types.ts:62`、`packages/shogi/src/index.ts:76`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### 終局（詰み・合法手なし・千日手・500手）

- 着手後、相手に合法手がなければ相手の負けです。王手中なら `checkmate`、王手でなければ `no_legal_actions` です。
- 千日手: 盤（所属・駒種・成り）、双方の持ち駒、手番が同じ局面が 4 回で判定します。初回の出現時から片方の「王手でない着手」の数が増えていなければ、その側の連続王手の千日手（`perpetual_check`）で負け、そうでなければ引き分け（`repetition`）です。指し直しはせず、次局は通常の抽選です。
- 500 手: 手数 500 以上で、手番側が王手されていない局面になった時点で引き分け（`move_limit`）です。詰み・千日手を先に処理します。
- 結果は `winner`（`south`／`north`／`null`）と理由です。外部の脱落も「本人の負け」として同じ形にします。

- **根拠**: `packages/shogi/src/index.ts:89`、`packages/shogi/src/repetition.ts:3`、`packages/shogi/src/repetition.ts:10`、`packages/shogi/src/adjudication.ts:93`、`packages/shogi/src/results.ts:11`、`docs/rules/shogi.md:21`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 千日手の判定に過去の出現回数（SQLite）が要ります。状態だけでは判定できません。

### 持将棋提案

- 提案できるのは、少なくとも一方の王が敵陣 3 段にいて、双方とも王手されていない局面だけです。提案・取消は手番を問わず行え、時計を止めず手番も変えません（`requiresTurn` が偽、`endsTurn` が偽）。取消はいつでもできます。
- 双方が提案した局面で点数を数えます。王を除く盤上と持ち駒の全部で、飛・角（成駒含む）5 点、他 1 点です。24 点未満の側が負け（`impasse`）、双方 24 点以上なら引き分けです。
- 着手で提案は消えます。提案・取消は棋譜イベントに残ります。
- CPU は、脱落していない人間全員が提案していて提案できる局面なら同意し、そうでなければ自分の提案を取り消します。人間の提案の直後にも同意を判定します。

- **根拠**: `packages/shogi/src/adjudication.ts:12`、`packages/shogi/src/adjudication.ts:31`、`packages/shogi/src/adjudication.ts:71`、`packages/shogi/src/rules.ts:80`、`apps/worker/src/adapters/room/games/shogi/progress.ts:129`、`apps/worker/src/adapters/room/games/shogi/adapter.ts:86`、`docs/rules/shogi.md:28`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: CPU は自分の点数を確かめずに同意します（「見直し候補」）。

### 入玉宣言

- 500 手未満の自分の手番に宣言できます。自王が敵陣 3 段、王手されていない、敵陣の自駒（王を除く）10 枚以上、点数 24 点以上が条件です。点数は自分の持ち駒と敵陣 3 段の自駒だけで数えます。
- 条件を満たし 31 点以上なら宣言側の勝ち、24〜30 点なら引き分け（`declaration`）、条件を満たさなければ宣言側の負け（`invalid_declaration`）です。
- CPU は勝てる宣言だけを、着手より優先して行います。

- **根拠**: `packages/shogi/src/adjudication.ts:40`、`packages/shogi/src/adjudication.ts:62`、`packages/shogi/src/definition.ts:13`、`apps/worker/src/adapters/room/games/shogi/progress.ts:111`、`docs/rules/shogi.md:36`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### 棋譜表記とその他

- 表記は「1: ▲7六歩」「2: △3四歩」です。筋は `9 - x`、段は `y + 1` の漢数字、先手を下に固定します。成・不成・打・同・方向語の規則は正本どおりで、実装は `packages/shogi-ui` にあります。外部敗北・提案・宣言は「▲ 投了」「△ 持将棋取消」「▲ 入玉宣言」の形で手数を増やしません。
- 三人攻撃禁止、撃破数、完全優勝、戦法別戦績、戦型通知、バッジはありません。
- レート戦（10 分切れ負け、補充 CPU の定跡など）は [play.md](play.md) と [cpu-ai-tools.md](cpu-ai-tools.md) を参照します。

- **根拠**: `packages/shogi-ui/src/shogiNotation.ts:28`、`packages/shogi-ui/src/shogiNotation.ts:61`、`docs/rules/shogi.md:57`、`docs/rules/shogi.md:54`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 内部座標 A1〜I9 と表示の筋・段が別物です。保存形式は内部座標です。

## 四人将棋（four-shogi）

正本は `docs/rules/four-shogi.md` の「確定ルール仕様」です。

### 盤・陣営・初期配置

- 9×9、4 陣営 `south`／`west`／`north`／`east`。各陣営は王・飛・金 2・銀 2・歩 3 の 9 枚（計 36 枚）で、角・桂・香はありません。持ち駒は飛・金・銀・歩の 4 種で、全員 0 枚から始めます。
- 南の配置は王 E9、飛 E8、金 D9・F9、銀 C9・G9、歩 D8・F8・E7。他の陣営は回転です。
- 開始・再戦ごとに 4 方向を抽選し、南が初手、通常順は南→西→北→東です。
- ダブルスのチームは南・北と西・東です。

- **根拠**: `packages/four-shogi/src/types.ts:1`、`packages/four-shogi/src/types.ts:18`、`packages/four-shogi/src/board.ts:196`、`packages/four-shogi/src/game.ts:59`、`apps/worker/src/adapters/room/games/four-shogi/progressStore.ts:83`、`docs/rules/four-shogi.md:47`、`docs/rules/four-shogi.md:74`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### 駒の動き・成り・持ち駒・打ち駒

- 成れる区域は各陣営の対面側 3 列／3 行の盤幅全体です。飛・銀・歩は区域への出入り・区域内の移動で成りを選べ、歩の最終段は成りが必須です。
- 捕獲した駒は捕獲者の不成の持ち駒になります。味方（ダブルス）と王は取れません。
- 二歩は自陣営の不成の歩だけで判定します。自分の最終段への歩打ち、打ち歩詰め（直接王手をかける生存中の王に対して）、脱落者の王（裏王）の一つ手前への歩打ちを禁止します。突き歩詰めは許します。
- 自王を王手にさらす手を禁止します。

- **根拠**: `packages/four-shogi/src/board.ts:50`、`packages/four-shogi/src/board.ts:64`、`packages/four-shogi/src/moves.ts:45`、`packages/four-shogi/src/moves.ts:106`、`packages/four-shogi/src/moves.ts:111`、`packages/four-shogi/src/moves.ts:136`、`docs/rules/four-shogi.md:87`、`docs/rules/four-shogi.md:108`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 利きは幾何的に数え、攻撃側の自王の安全を再帰的に確かめません。

### 王手・手番・詰み・脱落の処理順

- 着手を確定したら、生存する全員の王手と応手を同じ盤面で調べ、詰みの陣営を一括で脱落させます（同時詰みは同順位）。
- 次の手番は、王手されている生存陣営があれば直前の着手者から順に最初の王手中の陣営、なければ通常順の次の生存陣営です。手番の予約列は持ちません。
- 選ばれた陣営が王手なしで合法手 0 なら `no_legal_actions` で脱落させ、選び直します。その後に合意引分、最後に千日手を判定します。
- 脱落した陣営の王は「裏王」（利きなし・移動しない・取れない障害物）、他の駒は動かない駒として残り、生存者が取れます。持ち駒はルール上 0 にし、表示用の枚数だけ別に保存します（KV `shogi-eliminated-hands`）。
- 手番外の脱落では、手番者が生存していれば手番と時計を保ちます。

- **根拠**: `packages/four-shogi/src/progression.ts:8`、`packages/four-shogi/src/progression.ts:88`、`packages/four-shogi/src/progression.ts:100`、`packages/four-shogi/src/game.ts:174`、`apps/worker/src/adapters/room/games/four-shogi/progressRecords.ts:7`、`docs/rules/four-shogi.md:197`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 表示用の脱落者の持ち駒はルール状態に含めません。合法手・CPU・千日手に混ぜないことが決まりです。

### 三人攻撃禁止

- シングルスで設定が ON、かつ 4 人全員が生存している間だけ働きます。誰かが脱落したら履歴ごと無効になります。ダブルスでは成立しません。
- 2 人が同じ標的へ攻撃状態にある間、第三者の新しい攻撃を禁止します。攻撃は王手・捕獲・新しい取りの狙い・王の周囲の封鎖の 4 分類です。応手と取り返しは攻撃に数えず、一手撃破とその標的を攻撃する以外に手がない場合は例外です。
- 違反手は `three_player_attack` で拒否します。対局状態には、合法手とは別に「三人攻撃で禁止された手」の一覧を載せます。
- 新規ルームと「すぐ遊ぶ」の既定は ON です。大会版 1 は ON 固定、大会版 2 は公開時の設定です。

- **根拠**: `packages/four-shogi/src/attacks.ts:64`、`packages/four-shogi/src/attacks.ts:166`、`packages/four-shogi/src/game.ts:122`、`packages/four-shogi/src/game.ts:139`、`packages/four-shogi/src/catalog.ts:8`、`docs/rules/four-shogi.md:130`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 判定の細部（PDF の表と補完 FS-010〜FS-014）は正本を移します。状態に攻撃関係・解除待ち・標的駒 ID・取り返し対象マスを持ちます。

### 順位と終局

- シングルス: 脱落者には未確定の最下位を与えます（`生存数 - 同時脱落数 + 1` 位）。生存者 1 人で `last_player`、0 人で `no_survivors`（引き分け）です。
- ダブルス: 誰か 1 人の脱落でそのチームの負け（`team_eliminated`）。同じ盤面で両チームに詰みが出たら引き分け（`simultaneous_mate`）。個人の順位は付けません。
- `no_humans`: 通常ルームとレート戦のシングルスで、生存する人間が 0 人になったら終局し、残った CPU を全員 1 位にします。大会では使いません。
- 撃破数: シングルスで受理された着手が新たに詰ませた人数を着手者に数え、記録・戦績にだけ使います（順位は変えません）。

- **根拠**: `packages/four-shogi/src/progression.ts:31`、`packages/four-shogi/src/progression.ts:64`、`packages/four-shogi/src/progression.ts:77`、`apps/worker/src/adapters/room/games/four-shogi/progress.ts:162`、`apps/worker/src/adapters/room/games/four-shogi/progressRecords.ts:24`、`packages/four-shogi/src/types.ts:44`、`docs/rules/four-shogi.md:217`、`docs/rules/four-shogi.md:272`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### 千日手と合意引分

- 千日手: 初期局面を 1 回目として同一局面 4 回で引き分け（`repetition`）。比較に盤上駒（所属・駒種・成り）、生存陣営と持ち駒、手番、三人攻撃が働く間は攻撃履歴も含めます。連続王手も引き分けで、反則負けにしません。シングルスは生存者全員が同率 1 位です。
- 合意引分: 生存者が自分の手番で提案・取消します。提案は着手後も残り、脱落で消えます。生存者全員がそろったら引き分け（`agreement`）です。時計・手番・千日手の回数を変えません。大会では `forbidden` で拒否します。
- CPU は自分の手番で、生存する人間が 1 人以上いて全員が提案中なら提案し、そうでなければ取り消します。
- 持将棋、入玉宣言、手数上限はありません。

- **根拠**: `packages/four-shogi/src/repetition.ts:9`、`packages/four-shogi/src/repetition.ts:66`、`packages/four-shogi/src/game.ts:94`、`packages/four-shogi/src/progression.ts:70`、`packages/four-shogi/src/rules.ts:79`、`apps/worker/src/adapters/room/games/four-shogi/progress.ts:138`、`apps/worker/src/adapters/room/games/four-shogi/cpu.ts:250`、`docs/rules/four-shogi.md:229`、`docs/rules/four-shogi.md:242`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: レート戦では合意引分を禁止していません（「見直し候補」）。

### 戦型判定と棋譜表記

- 16 戦型を、指定 9 枚の駒種・不成・位置の完全一致で判定する純粋関数です（解析版 3、規則版 1 だけ対応）。4 陣営に回転して照合し、脱落陣営は除きます。合法手・CPU・千日手には使いません。サーバーは本人の着手で不成立→成立になった戦型を対人シングルスとレート戦の記録に残します。
- 表記は「1: 南5六歩」の形で、通常将棋の規則を共用します。通常の補助語で区別できない龍の縦移動だけ「直」「直上」「直引」を使います。外部脱落・提案は「南 投了」「西 引分提案」です。

- **根拠**: `packages/four-shogi/src/formations.ts:6`、`packages/four-shogi/src/formations.ts:161`、`packages/four-shogi/src/formationCatalog.ts:4`、`apps/worker/src/adapters/record/shogiFormationUsage.ts:41`、`packages/shogi-ui/src/shogiNotation.ts:143`、`docs/rules/four-shogi.md:64`、`docs/rules/four-shogi.md:322`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 戦型の通知 UI は [screens.md](screens.md)、戦法別戦績は [play.md](play.md) を参照します。

## リバーシ（reversi）

正本は `docs/rules/reversi.md` です。

- 8×8、黒白 2 人。初期配置は黒 E4・D5、白 D4・E5。開始・再戦ごとに色を抽選し、黒から打ちます。
- 1 枚以上挟む手だけが合法で、複数方向をすべて返します。相手を 0 枚にする手も許します。
- 自発的なパスはありません。合法手がなければ自動パスし、時計を動かさず、手数に数えません。パスした色はイベントの `passedColors` に残ります。
- 盤が埋まる（`board_full`）か、双方が続けて自動パス（`all_passed`）で終局し、実際の石数が多い側の勝ち、同数は引き分けです。脱落で相手が残れば `last_player` で相手の勝ちです。
- 引分提案はありません。ゲーム設定もありません。
- 棋譜の着手ラベルは「1: 黒D3」の形（色と座標の間に空白なし）、パスは「黒 パス」、外部脱落は「黒 投了」です。

- **根拠**: `packages/reversi/src/index.ts:38`、`packages/reversi/src/index.ts:120`、`packages/reversi/src/index.ts:150`、`packages/reversi/src/index.ts:163`、`packages/reversi/src/index.ts:231`、`packages/reversi/src/catalog.ts:6`、`apps/web/src/features/room/replayFrames.ts:29`、`docs/rules/reversi.md:5`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: エンジンは 4 人用と同じ「脱落・連続パス」の作りで、2 人用でも `eliminatedColors` と `consecutivePasses` を持ちます。

## 四人リバーシ（four-reversi）

正本は `docs/rules/four-reversi.md` の「確定ルール仕様」です。

- 8×8、4 色（黒・白・赤・青）。初期配置は黒 D3・E4、白 D5・E6、赤 D4・C5、青 F4・E5。開始・再戦ごとに色を抽選し、黒→白→赤→青で進みます。ダブルスは黒・赤と白・青のチームです。
- 他色を 1 枚以上挟む手だけが合法で、間の他色はすべて自分の色へ返します。味方も返します。
- 全滅手の禁止: 返した後に、自分以外の継続中のプレイヤー（味方を含む）のいずれかが 0 枚になる手は合法手に数えません（`eliminates_player`）。脱落した色は保護しません。
- 合法手がなければ即座に自動パスし、時計を動かさず手数に数えません。継続中の全員が続けて自動パスしたら終局（`all_passed`）、盤が埋まれば `board_full` です。
- シングルス: 終局時の石数順で順位を付け、同数は同順位で次を飛ばします（例 20・20・15・9 枚 → 1・1・3・4 位）。脱落者は未確定の最下位で、石は返せる状態で残します。継続者が 1 人なら `last_player` で 1 位です。
- ダブルス: チーム 2 人の合計石数で勝敗、同数は引き分けです。1 人の脱落でそのチームの負け（`team_eliminated`）です。
- 引分提案はありません。結果の石数は最後まで在籍したプレイヤーの分だけ持ちます。

- **根拠**: `packages/four-reversi/src/engine.ts:64`、`packages/four-reversi/src/engine.ts:112`、`packages/four-reversi/src/engine.ts:116`、`packages/four-reversi/src/engine.ts:171`、`packages/four-reversi/src/engine.ts:274`、`packages/four-reversi/src/moves.ts:65`、`packages/protocol/src/rooms.ts:115`、`docs/rules/four-reversi.md:13`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: レート戦は CPU だけが残っても終局まで進みます（四人将棋の `no_humans` と違います）。

## 五目並べ（gomoku）

正本は `docs/rules/gomoku.md` です。

- 15×15 の交点、黒白 2 人、空の盤から。開始・再戦ごとに色を抽選し、黒から交互に置きます。初手は自由、パス・色の交換・待ったはありません。
- 禁手ルール（1 つの ON／OFF、既定 ON）: OFF は両色とも 5 連以上で勝ち。ON は黒だけ三三・四四・長連を禁手とし、黒はちょうど 5 連で勝ち、白は 5 連以上で勝ちです。
- 禁手判定は RIF 規則に沿い、三三は発展手が禁手にならない「本物の三」を再帰的に数えます。黒が同時に 5 連を作る手は禁手より優先して勝ちです。人間・CPU・サーバー・棋譜再生で同じ判定を使います。
- 禁手の着手は拒否し、エラーは `gomoku_double_three`、`gomoku_double_four`、`gomoku_overline` とそれらの組み合わせ（例 `gomoku_double_three_overline`）です。
- 終局: 5 連で即勝ち（`five`）、勝者なく満盤なら引き分け（`board_full`）、次が黒で禁手 ON のとき空点が残っていても合法手が 0 なら黒の負け（`no_legal_moves`）。脱落は相手の勝ち（`last_player`）です。結果に勝った連（最大 4 本）を持ちます。
- レート戦・大会・引分提案はありません。棋譜ラベルは「1: 黒 H8」です。

- **根拠**: `packages/gomoku/src/index.ts:40`、`packages/gomoku/src/index.ts:87`、`packages/gomoku/src/index.ts:130`、`packages/gomoku/src/index.ts:167`、`packages/gomoku/src/forbidden.ts:64`、`packages/gomoku/src/forbidden.ts:103`、`apps/worker/src/adapters/room/games/gomoku/progressErrors.ts:4`、`packages/gomoku/src/catalog.ts:6`、`docs/rules/gomoku.md:16`、`docs/rules/gomoku.md:46`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 禁手判定は探索予算で打ち切りません。黒の合法手なし判定は全空点を走査します。

## 四人五目並べ（four-gomoku）

正本は `docs/rules/four-gomoku.md` です。

- 15×15、4 色（黒・白・赤・青）、空の盤から。開始・再戦ごとに色を抽選し、黒→白→赤→青。全色とも禁手なし、設定もありません。
- シングルス: 自色だけの 5 連以上で「勝ち抜け」し、未確定の最上位の順位を得て手番から外れます。石は残りますが他人の連をつなぎません。脱落者は未確定の最下位です。残り 1 人は残った順位で確定します（`last_player`）。満盤なら未確定者全員を最上位の未確定順位で同順位（`board_full`）にします。全員の順位確定で終局し、結果の理由は `ranked`／`last_player`／`board_full` です。各順位に確定理由（`five`、脱落理由、`last_player`、`board_full`）を持ちます。
- ダブルス: 味方 2 色を混ぜた 5 連以上でチームの勝ち（`five`）、1 人の脱落でそのチームの負け（`team_eliminated`）、満盤は引き分けです。
- 勝ち抜け後の切断・退室は順位を変えません。途中の順位確定ではルームは対局中のままです。
- 表示用に各色の最後の着手（`lastMoves`）を持ちます。規則版 1 の照合には含めません。
- 大会（シングルス）だけに対応し、レート戦と引分提案はありません。棋譜ラベルは「5: 赤 H7」です。

- **根拠**: `packages/four-gomoku/src/index.ts:44`、`packages/four-gomoku/src/index.ts:64`、`packages/four-gomoku/src/index.ts:115`、`packages/four-gomoku/src/index.ts:144`、`packages/four-gomoku/src/index.ts:180`、`apps/worker/src/adapters/room/games/four-gomoku/progress.ts:38`、`packages/four-gomoku/src/replay.ts:16`、`docs/rules/four-gomoku.md:17`、`docs/rules/four-gomoku.md:37`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 満盤で全員同率 1 位なら各人の優勝数に加算します（戦績の扱いは [play.md](play.md)）。

## 食い違い・未決・見直し候補

### docs と実装の食い違い

- リバーシ 2 種の着手にも局 ID と局面の版が必須です。開発文書は「リバーシの石置きには付けません」、四人リバーシの正本は「公開のRoom・着手コマンドへrevisionを追加しない」と書いています。実装は両方とも `roundId`・`positionRevision` が無い着手を拒否し、四人リバーシの Room も版を持ちます（ルーム仕様 `docs/specs/room.md:23` は実装と一致）。docs: `docs/development.md:303`、`docs/rules/four-reversi.md:99`。実装: `apps/worker/src/adapters/room/games/reversi/adapter.ts:27`、`apps/worker/src/adapters/room/games/four-reversi/adapter.ts:24`、`packages/protocol/src/rooms.ts:303`。
- 将棋の CPU による持将棋提案への同意は、人間の提案の直後に最低 2 秒を待たずに確定し、そのまま点数裁定で終局します。docs は「CPU の宣言・同意による終局も同じ最低待ち時間に従う」としています。docs: `docs/specs/room.md:149`、`docs/rules/shogi.md:45`。実装: `packages/contexts/room/src/use-cases/game.ts:36`、`apps/worker/src/adapters/room/games/shogi/adapter.ts:86`、`apps/worker/src/adapters/room/games/shogi/progress.ts:129`。

### 未決

- 四人将棋のレート戦で合意引分を許すかは、docs に定めがありません。実装は大会だけ拒否し、レート戦では CPU が人間全員の提案に合わせて同意します（`apps/worker/src/adapters/room/games/four-shogi/progress.ts:143`、`apps/worker/src/adapters/room/games/four-shogi/cpu.ts:250`、`docs/rules/four-shogi.md:242`）。レート計算での同率 1 位の扱いは [play.md](play.md) を参照します（この文書では未確認）。
- 将棋の CPU が「成立可能なら同意」する条件に、CPU 自身の点数が 24 点以上かを含めるかは docs に書かれていません。実装は点数を確かめずに同意し、24 点未満なら CPU が負けます（`docs/rules/shogi.md:51`、`apps/worker/src/adapters/room/games/shogi/progress.ts:129`、`packages/shogi/src/adjudication.ts:85`）。

### 見直し候補

- カタログの `rating`（`elo`／`skill`／`none`）は本番コードから使われていません（`packages/game-contract/src/index.ts:22`、`packages/reversi/src/catalog.ts:9`）。
- 待ち列のキー文字列が現在の時計と一致しません（例 四人将棋 `180000:0` だが実際は秒読み 30 秒）。復旧用に残しているので、作り直しでは時計と無関係な識別子にします（`packages/protocol/src/matchmaking.ts:15`、`packages/protocol/src/matchmaking.ts:29`）。
- 時計の包み関数が 3 つ（`clock.ts`、`reversiClock.ts`、`shogiClock.ts`）あり、中身は同じ `advanceTurnClock` です（`apps/worker/src/adapters/room/clock.ts:54`、`apps/worker/src/adapters/room/reversiClock.ts:49`、`apps/worker/src/adapters/room/shogiClock.ts:21`）。
- 棋譜の持ち方が 2 種類残っています。対局中の石のゲームは 1 手ごとに全盤面を KV に積み、D1 保存時にイベント形式へ変換します。将棋 2 種は最初からイベント形式です（`apps/worker/src/adapters/room/games/reversi/progressStore.ts:117`、`apps/worker/src/adapters/record/snapshotMatchEvents.ts:43`、`apps/worker/src/adapters/room/games/eventGameStore.ts:12`）。リバーシ 2 種に `rulesVersion` がない点もそろえる候補です（`packages/protocol/src/rooms.ts:142`）。
- 三人攻撃禁止と禁手の設定変更はシステムチャットに出ず、モード変更だけ出ます（`apps/worker/src/adapters/room/games/settings.ts:33`、`apps/worker/src/adapters/room/games/four-shogi/progress.ts:221`、`apps/worker/src/adapters/room/games/gomoku/adapter.ts:15`）。
- 棋譜ラベルの空白がゲームで違います（リバーシ 2 種「1: 黒D3」、五目並べ 2 種「1: 黒 H8」）（`apps/web/src/features/room/replayFrames.ts:35`、`docs/rules/gomoku.md:82`）。
