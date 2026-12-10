# リアルタイム通信と Durable Object

Durable Object（DO）4 種類の責務、保存する状態、Alarm、ルームの WebSocket の通信契約、再接続と応答期限、DO と D1 の整合を書きます。HTTP の入口は [api.md](api.md)、対局の進め方は [play.md](play.md)、D1 の表は [data.md](data.md) に任せます。

## Durable Object の一覧

| binding | class | DO の名前（`getByName`） | 責務 | 根拠 |
| --- | --- | --- | --- | --- |
| `GAME_ROOM` | `GameRoom` | ルーム番号（5 桁の数字） | 1 ルームの参加者、対局の進行、時計、チャット、WebSocket | `apps/worker/src/durableObjects/gameRoom/gameRoom.ts:56` |
| `MATCHMAKING_COORDINATOR` | `MatchmakingCoordinator` | 待機列のキー（5 種類） | レート戦（と旧カジュアル）の待機列、組み合わせ、CPU の補充 | `apps/worker/src/durableObjects/matchmakingCoordinator/coordinator.ts:18` |
| `TOURNAMENT_COORDINATOR` | `TournamentCoordinator` | 大会のキー（D1 の `key`） | 大会ごとの待機、4 人の抽選、入室待ち、開始予約、公開 | `apps/worker/src/durableObjects/tournamentCoordinator/coordinator.ts:9` |
| `CPU_CAPACITY` | `CpuCapacity` | ゲーム ID（`reversi`、`shogi`、`four-reversi`、`four-shogi`） | 外部 AI を使う対局の数と CPU 席の予約 | `apps/worker/src/durableObjects/cpuCapacity.ts:16` |

- 4 つとも SQLite を使う DO です。宣言は `durable_objects.bindings` と `exports`（`"type": "durable-object", "storage": "sqlite"`）で、ローカル・本番・開発の 3 環境とも同じです。
- `wrangler.jsonc` に DO の `migrations`（`new_sqlite_classes` など）の配列はありません。`exports` だけでクラスを宣言しています。class の追加・改名・削除を Cloudflare がどう扱うかは未確認です。
- 状態は `ctx.storage.kv`（SQLite の上の同期 KV）と、将棋系の棋譜だけ `ctx.storage.sql` の表に置きます。
- 待機列のキーは `four-reversi:singles:v2:180000:0:casual-v1`（旧カジュアル）、`four-reversi:singles:v2:180000:0:rated-v1`、`four-shogi:singles:v1:180000:0:rated-v1`、`shogi:300000:30000:rated-v1`、`reversi:180000:0:rated-v1` です。キーの数字は時計の設定と一致しません（将棋は 10 分、リバーシは 5 分）。復旧のためにキーを変えずに時計だけ変えたためです。
- **根拠**: `apps/worker/wrangler.jsonc:30-63`、`apps/worker/wrangler.jsonc:118-152`、`apps/worker/src/worker.ts:48-51`、`packages/protocol/src/matchmaking.ts:3-45`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 本番の DO の中身（進行中のルーム、待機列、大会の状態、保存待ちの棋譜）はクラス名とストレージに結びついています。作り直しで class 名や binding を変えると、既存の DO の状態に届かなくなります。棋譜・レートを失わない移行手順が要ります（未決）。

## GameRoom

### 責務と入口

- 1 ルームの正本です。席、参加資格、ホスト、設定、対局の局面と時計、ルーム内チャット、接続中の WebSocket を持ちます。D1 へは複製せず、ロビーの索引・棋譜・席の台帳などへ「保存待ち」を経由して反映します（下の「DO と D1 の整合」）。
- 入口は RPC のメソッド（Worker、ほかの DO から呼ぶ）、`fetch`（WebSocket の昇格だけ）、WebSocket のイベント、`alarm` です。主な RPC は次のとおりです。

| 呼び出し元 | RPC |
| --- | --- |
| HTTP のルート | `createRoom`、`joinRoom`、`leaveRoom`、`getRoomSnapshot`、`getRoomEntrySnapshot`、`getRoomMembership`、`issueViewerToken`、`getShogiReplay`、`getFourShogiAnalysisReplay`、`clearRoomName`、`getShareMetadata`、`getPublicMetadata`、`inspectReport`、`moderateMessage`、`readAvatarFrameSubjects`、`resolvePlayerProfile` |
| 登録の引き継ぎ | `beginGuestRegistration`、`getGuestRegistration`、`completeGuestRegistration`、`cancelGuestRegistration`、`validateGuestRegistrationAccount`、`armGuestMatchClaims`、`guestMergeConflict` |
| 席の台帳の回収 | `accountReservationState`、`cancelAccountReservation` |
| MatchmakingCoordinator | `prepareMatchmakingRoom`、`getMatchmakingState`、`abortMatchmakingRoom`、`rekeyMatchmakingPlayer` |
| TournamentCoordinator | `prepareTournamentRoom`、`getTournamentReservationState`、`abortTournamentRoom`、`rekeyTournamentPlayer` |
| 退会の処理 | `purgeAccount` |
| 毎時の処理・ロビー索引 | `refreshLobbyIndex`、`checkRoomIndexRetention` |

- すべての入口（2 つを除く）は `wrapRoomAlarmEvents` で包み、処理の最後に Alarm を 1 回だけ合わせます。`checkRoomIndexRetention` と `readAvatarFrameSubjects` は意図して包みません（型テストで固定）。
- 多くの入口は最初に `reconcileDeadlines` を呼びます。退会したアカウントの消去、期限（時計、復帰、CPU の予定など）の処理、保存待ちのジョブの起動を、HTTP・WebSocket・Alarm のどれからでも同じ順で行います。
- コンストラクターでは旧計測の保存待ち（`analytics-pending:*`、`analytics-player-aliases`）を一度だけ消します（`legacy-analytics-purged`）。
- **根拠**: `apps/worker/src/durableObjects/gameRoom/gameRoom.ts:56-282`、`apps/worker/src/adapters/room/roomAlarmEvents.ts:103-160`、`apps/worker/test/roomAlarmEvents.type-test.ts:15-25`、`apps/worker/src/durableObjects/gameRoom/deadlines.ts:13-68`、`apps/worker/src/adapters/room/state.ts:98-106`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 旧計測の掃除は「フェーズ 6 の掃除で消す」対象です（`apps/worker/src/durableObjects/matchmakingCoordinator/coordinator.ts:24`）。

### 保存する状態（storage のキー）

| キー | 中身 | 根拠 |
| --- | --- | --- |
| `room` | ルームの状態（席、設定、局面、時計、`instanceId`、`reconnectDeadline` など） | `apps/worker/src/adapters/room/games/progressHelpers.ts:7` |
| `room-state-version` | 保存形式の版（旧形式の移行用） | `apps/worker/src/adapters/room/roomStateVersion.ts:5` |
| `membership:<資格のハッシュ>` | 参加資格のハッシュからプレイヤー ID と役割 | `apps/worker/src/durableObjects/gameRoom/storageKeys.ts:10` |
| `player-token:<playerId>` | プレイヤーから資格のハッシュへの逆引き | `apps/worker/src/durableObjects/gameRoom/storageKeys.ts:11` |
| `seat-account:<playerId>` | 席とアカウントの対応 | `apps/worker/src/durableObjects/gameRoom/storageKeys.ts:8` |
| `cancelled-admission:<operationId>` | 取り消した入室（遅れて届いた確定を拒む印） | `apps/worker/src/durableObjects/gameRoom/storageKeys.ts:9` |
| `account-cleanups` | 席の台帳（D1）の後始末の保存待ち | `apps/worker/src/flows/accountSeats/types.ts:14` |
| `disconnected-at:<playerId>` | 最後の接続が切れた時刻 | `apps/worker/src/durableObjects/gameRoom/storageKeys.ts:4` |
| `departed:<playerId>` | 退室の記録 | `apps/worker/src/adapters/room/state.ts:12` |
| `chat` | ルーム内チャットの直近 100 件（システム発言を含む） | `apps/worker/src/durableObjects/gameRoom/storageKeys.ts:1`、`packages/protocol/src/rooms.ts:933` |
| `chat-muted` | ミュートしたプレイヤー ID の配列 | `apps/worker/src/durableObjects/gameRoom/storageKeys.ts:2` |
| `last-chat-at:<playerId>` | チャットとスタンプの最終送信時刻（3 秒制限に使う） | `apps/worker/src/durableObjects/gameRoom/storageKeys.ts:5` |
| `viewer-secret` | 観戦者用の通報トークンを作る HMAC の鍵 | `apps/worker/src/durableObjects/gameRoom/storageKeys.ts:3` |
| `round-replay` | 進行中の局の棋譜（将棋系以外） | `apps/worker/src/adapters/room/games/progressHelpers.ts:8` |
| `match-start`、`shogi-match-start`、`standard-shogi-match-start` | 進行中の局の保存用の開始情報 | `apps/worker/src/adapters/record/matchStore.ts:42`、`apps/worker/src/adapters/record/shogiMatchStore.ts:58-85` |
| `match-pending:*`、`shogi-match-pending:*`、`standard-shogi-match-pending:*` | 終局した対局の D1 への保存待ち | `apps/worker/src/adapters/record/matchStore.ts:43`、`apps/worker/src/adapters/record/shogiMatchStore.ts:59-85` |
| `profile-ratings:<matchId>` | 対局のプロフィールとレートの控え | `apps/worker/src/adapters/rating/profileRatings.ts:19` |
| `shogi-eliminated-hands` | 四人将棋の脱落者の持ち駒 | `apps/worker/src/adapters/room/games/four-shogi/progressRecords.ts:7` |
| CPU のジョブ（`shogi-cpu-job`、`standard-shogi-cpu-job`、`standard-shogi-external-cpu-job`、`reversi-external-cpu-job`、`gomoku-cpu-job`、`four-gomoku-cpu-job`、`four-reversi-cpu-job`、`four-reversi-ai-job`、`four-shogi-ai-job`） | CPU の着手予定と外部 AI の要求 | `apps/worker/src/adapters/room/lifecycleStorage.ts:31-38`、`apps/worker/src/adapters/room/games/shogi/cpu.ts:25`、`apps/worker/src/adapters/room/games/reversi/progressStore.ts:32` |
| `external-cpu-capacity`、`external-cpu-capacity-sequence` | CpuCapacity の予約の控えと番号 | `apps/worker/src/durableObjects/gameRoom/storageKeys.ts:12`、`apps/worker/src/adapters/room/cpuCapacity.ts:7` |
| `room-index-revision`、`room-index-pending` | ロビーの索引（D1）の更新番号と反映待ち | `apps/worker/src/adapters/room/indexJob.ts:9-10` |
| `guest-match-claims-pending` | ゲストの対局の引き継ぎの反映待ち | `apps/worker/src/flows/guestRegistration/claims.ts:7` |
| `guest-registration:<id>`、`guest-registration-cancelled:<id>`、`guest-registration-active:<playerId>`、`guest-registration-target:<matchId>:<playerId>` | 終局後の登録引き継ぎ | `apps/worker/src/adapters/account/registrationTypes.ts:6-11` |
| `matchmaking:<matchId>`、`matchmaking-version:<playerId>`、`matchmaking-cancelled:<matchId>` | レート戦の入室予約、資格の世代、取消 | `apps/worker/src/adapters/room/alarm.ts:36-39`、`apps/worker/src/flows/matchmakingRoom/rekey.ts:36-48` |
| `tournament-room`、`tournament-reservation:<matchId>`、`tournament-cancelled:<matchId>`、`tournament-credential-version:<playerId>`、`tournament-return`、`active-tournament-context`、`tournament-state-pending:*` | 大会ルームの予約、資格の世代、移った人への通知、D1 への反映待ち | `packages/contexts/tournament/src/domain/room.ts:55-81` |
| `analytics-active`、`analytics-player:<id>`、`analytics-waiting-room` | 利用イベントの集計用 | `apps/worker/src/usageEvents/matches.ts:24-27` |
| `legacy-analytics-purged` | 旧計測を消した印 | `apps/worker/src/adapters/room/state.ts:99-104` |

- 将棋系の棋譜は SQL の表に置きます。四人将棋は `shogi_*`、通常将棋は `standard_shogi_*` で、それぞれ `_rounds`、`_events`、`_repetitions`、`_archives` の 4 表です。
- ルームを閉じると、`room`、局面、チャット、CPU のジョブ、`viewer-secret` などを消します。保存待ちの棋譜とその再試行は残します。同じ番号で次に作るルームは、新しい `instanceId` を持ちます。
- **根拠**: `apps/worker/src/adapters/room/games/eventGameStore.ts:15-28`、`apps/worker/src/adapters/room/lifecycleStorage.ts:20-53`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: キーと値の形は ADR 0010 の分割の前から変えていません（`docs/development.md:482`）。本番の DO には旧形式の値が残りうるので、`room-state-version` による移行の経路を捨てる前に、残りがないことを確かめます（未確認）。

### Alarm

- ルームの Alarm は常に 1 つで、次の期限のうち最も早い時刻に合わせます。
  - 人間の席の `reconnectDeadline`（登録引き継ぎ中の席を除く）
  - CPU だけで進みうるルームの放置の期限（`lastActivityAtMs` から 24 時間）
  - 登録引き継ぎの席の保持期限（`holdUntilMs`）
  - 対局中の手番の期限（`clock.turnExpiresAt`）と CPU の着手予定
  - 7 種類のジョブの再試行時刻（CPU の枠、ロビー索引、席の後始末、棋譜、将棋の棋譜、ゲストの引き継ぎ、大会の状態）
  - 大会ルームの入室猶予（準備から 30 秒か大会の終了の早い方）と開始予定
  - レート戦ルームの入室猶予（準備から 30 秒）、開始予定、AI の準備（ウォームアップ）の次回
- `alarm()` は `reconcileDeadlines(true)` です。CPU の枠の反映と、対局中の CPU の枠の回復も行います。CPU の手は Alarm の中だけで進めます。
- 外部 AI の応答は、DO の入力ゲートとトランザクションを持ったまま待ちません。応答の後に期限を処理し直してから適用します。
- **根拠**: `apps/worker/src/adapters/room/alarm.ts:9-42`、`apps/worker/src/adapters/room/roomAlarm.ts:24-70`、`apps/worker/src/durableObjects/gameRoom/gameRoom.ts:239-241`、`apps/worker/src/durableObjects/gameRoom/deadlines.ts:13-56`、`docs/specs/room.md:53`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 期限は GET・認証・操作の入口でも照合するので、Alarm が遅れても境界は守られます（`docs/architecture.md:91`）。

## ルームの WebSocket

### 接続と認証

- URL は `wss://<同じホスト>/api/rooms/<ルーム番号>/ws` です。クエリは次の任意項目だけを受けます（ほかの項目は 400）。
  - `instanceId`: ルームの世代。違えば 410 `room_changed` で接続しません。
  - `formationAnalysis=1`: 四人将棋の戦型解析をスナップショットに含める（タグ `formation-analysis-v1`）。
  - `eliminatedHands=1`: 脱落者の持ち駒を含める（タグ `eliminated-hands-v1`）。
  - `stamps=1`: スタンプの通知を受ける（タグ `room-stamps-v1`）。Web は `GET /rooms/:id?stamps=1` の `stampsSupported: true` を確かめたときだけ付けます。
- Worker は番号の形と `Upgrade: websocket` を確かめて DO の `fetch` へ渡します。DO は期限を処理し、ルームがなければ 404、`Upgrade` がなければ 426 を返します。
- 接続は Hibernation API（`ctx.acceptWebSocket`、`webSocketMessage`／`webSocketClose`／`webSocketError`）で受けます。DO が休止しても接続は残り、メモリは作り直されます。
- 接続直後、サーバーは `room.snapshot` と `room.chat.snapshot` を送ります。認証のない接続でもここまで届くので、観戦はこの状態の接続です。
- 認証はクエリやヘッダーではなく、接続後の最初のメッセージ `room.auth`（参加資格の原文、64 桁の 16 進）で行います。DO は SHA-256 のハッシュで `membership:*` を引き、成功すると接続の attachment に `{ tokenHash }` を保存します（`serializeAttachment`）。休止の後も attachment で本人を識別します。
- 同じ接続で別の資格の `room.auth` を送ると `unauthorized` です。同じ資格の複数接続は同じプレイヤーとして扱います。
- 参加資格の原文はブラウザの `sessionStorage` にあり、ルーム番号ごとに保存します。
- Origin の検査はありません。認証は資格の所持で決まります。
- **根拠**: `packages/protocol/src/rooms.ts:1185-1195`、`apps/worker/src/routes/roomRoutes.ts:135-150`、`apps/worker/src/durableObjects/gameRoom/fetch.ts:10-43`、`apps/worker/src/durableObjects/gameRoom/socket/authenticate.ts:12-60`、`apps/web/src/features/room/useRoomTransport.ts:669-672`、`apps/web/src/shared/roomMembership.ts:23-31`、`docs/architecture.md:87`
- **区分**: TetraBoard 固有（Tetra 共通候補: リアルタイム配信の基盤）
- **引き継ぎの注意**: スナップショットは接続ごとのタグで中身を変えます。新しい任意項目は、既存クライアントを壊さないようタグで出し分けてきた経緯があります（`docs/development.md:331`）。

### クライアントからサーバーへのメッセージ

- 文字列の JSON だけを受けます。バイナリと 8,192 文字を超える文字列は `room.error`（`invalid_request`）です。
- 大会ルームとレート戦ルームでは、準備、設定、CPU、開始の各コマンドと、引分を認めないゲームの引分提案を `forbidden` で拒みます。
- `room.auth` と `room.stamp.send` 以外は、認証済みの接続でなければ `unauthorized` です。

| type | 主な項目 | いつ送るか | 根拠 |
| --- | --- | --- | --- |
| `room.auth` | `token` | 接続が開いた直後。資格を持つときだけ | `packages/protocol/src/rooms.ts:1196` |
| `room.ready.set` | `ready` | 準備の切り替え | `packages/protocol/src/rooms.ts:1197` |
| `room.name.set` | `expectedPublicUpdatedAtMs`、`roomName`（null で消す） | ホストのルーム名の変更 | `packages/protocol/src/rooms.ts:1198-1202` |
| `room.settings.apply` | `expectedPublicUpdatedAtMs`、`timeControl`、任意の `roomName`、`mode`、`threePlayerAttackProhibited`、`forbiddenRules`、`cpus`（最大 3、`playerId` と `level`） | ホストの設定ダイアログの一括適用 | `packages/protocol/src/rooms.ts:1204-1219` |
| `room.mode.set` | `mode` | モードの個別変更 | `packages/protocol/src/rooms.ts:1203` |
| `room.time-control.set` | `timeControl` | 時計の個別変更 | `packages/protocol/src/rooms.ts:1220-1223` |
| `room.three-player-attack.set` | `prohibited` | 三人攻撃禁止の個別変更 | `packages/protocol/src/rooms.ts:1224` |
| `room.gomoku-forbidden.set` | `enabled` | 五目並べの禁手の個別変更 | `packages/protocol/src/rooms.ts:1225` |
| `room.cpu.add`、`room.cpu.remove`、`room.cpu.level.set` | `level`、`playerId` | CPU 席の個別操作 | `packages/protocol/src/rooms.ts:1226-1232` |
| `room.game.start` | なし | ホストの対局開始 | `packages/protocol/src/rooms.ts:1233` |
| `room.game.resign` | なし | 投了 | `packages/protocol/src/rooms.ts:1234` |
| `room.game.draw.set` | `proposed`、`roundId`、`positionRevision` | 将棋系の引分の提案と取消 | `packages/protocol/src/rooms.ts:1235-1240` |
| `room.game.declare` | `roundId`、`positionRevision` | 通常将棋の入玉宣言 | `packages/protocol/src/rooms.ts:1241-1245` |
| `room.game.action` | `roundId`、`positionRevision`（必須）、`action`（将棋の手、`placeGomokuStone`、`placeFourGomokuStone`、`placeStone`） | 着手 | `packages/protocol/src/rooms.ts:1248-1268` |
| `room.chat.send` | `text`（100 文字以内） | ルーム内チャット | `packages/protocol/src/rooms.ts:1246`、`packages/protocol/src/rooms.ts:932` |
| `room.stamp.send` | `instanceId`、`requestId`（UUID）、`stampId`（6 種類） | スタンプ。`stamps=1` の接続だけ | `packages/protocol/src/stamps.ts:16-21` |

- `roundId` と `positionRevision` のない旧形式の `placeStone` は、拒否と最新スナップショットで応えます（旧クライアントの救済）。
- **根拠**: `apps/worker/src/durableObjects/gameRoom/socket/message.ts:15-152`、`apps/worker/src/durableObjects/gameRoom/socket/dispatch.ts:15-55`、`packages/protocol/src/rooms.ts:1175-1183`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: `room.mode.set`、`room.time-control.set`、`room.three-player-attack.set`、`room.gomoku-forbidden.set`、`room.cpu.*` の個別コマンドは、一括の `room.settings.apply` と並んで残っています。今の Web が送るかは未確認です。

### サーバーからクライアントへのメッセージ

| type | 主な項目 | いつ送るか | 根拠 |
| --- | --- | --- | --- |
| `room.snapshot` | `room`、`presence`（`hostPlayerId`、`connectedPlayerIds`）、`serverNowMs`、任意の `formationAnalysis`、`eliminatedHands` | 接続直後。状態が変わるたびに全接続へ。操作を拒んだ後は本人へ | `packages/protocol/src/rooms.ts:1272-1279`、`apps/worker/src/durableObjects/gameRoom/snapshots.ts:38-120` |
| `room.authenticated` | `membership`（公開用）、スタンプ対応の接続には `interactionAvailableAtMs` | 認証の成功時。再戦待機ではホストの接続へ送り直す | `packages/protocol/src/rooms.ts:1280-1284`、`apps/worker/src/durableObjects/gameRoom/socket/membership.ts:28-57` |
| `room.chat.snapshot` | `messages`（最大 100） | 接続直後。投稿の受理とシステム発言の後に全接続へ | `packages/protocol/src/rooms.ts:1294-1297`、`apps/worker/src/durableObjects/gameRoom/chat.ts:44-62` |
| `room.chat.error` | `error`（`unauthorized`、`rate_limited`、`muted`、`invalid_request`、`internal_error`） | チャットを拒んだとき本人へ | `packages/protocol/src/rooms.ts:1298-1301` |
| `room.stamp.received` | `id`、`instanceId`、`requestId`、`senderId`、`stampId`、`sentAtMs` | スタンプの受理時。`stamps=1` の全接続へ（送信者を含む） | `packages/protocol/src/stamps.ts:22-30`、`apps/worker/src/durableObjects/gameRoom/stamps.ts:56-66` |
| `room.stamp.error` | `requestId`、`error`、任意の `interactionAvailableAtMs` | スタンプを拒んだとき本人へ | `packages/protocol/src/stamps.ts:31-43` |
| `room.tournament.return` | `tournamentId`、`matchId`、`instanceId`、`reason`（`unavailable`、`left`、`transferred`） | 大会の席が別の操作元へ移ったとき、大会ルームを閉じたとき | `packages/protocol/src/rooms.ts:1285-1291`、`apps/worker/src/flows/tournamentRoom/rekey.ts:176-194`、`apps/worker/src/durableObjects/gameRoom/connections.ts:27-40` |
| `room.error` | `error`（`not_found`、`unauthorized`、`forbidden`、`not_ready`、`cpu_capacity_full`、`not_your_turn`、`invalid_move`、五目並べの禁手 8 種、`time_expired`、`room_changed`、`stale_position` など 30 種） | コマンドの拒否、ルームの消失 | `packages/protocol/src/rooms.ts:1302-1333` |

- 送る前に必ず zod の通信契約で検証します（`roomSocketContract.message.parse`）。
- サーバーが接続を閉じるのは次のときです。コードは 1000（理由: 席の終了、退会、資格の更新、操作元の変更、大会の操作元の移動）か、エラー時の 1011 です。ルームを閉じたときは全接続に `room.tournament.return` か `room.error`（`not_found`）を送ってから閉じます。
- **根拠**: `apps/worker/src/durableObjects/gameRoom/connections.ts:11-47`、`apps/worker/src/adapters/room/effects.ts:12`、`apps/worker/src/flows/accountPurge/purge.ts:38`、`apps/worker/src/flows/guestRegistration/complete.ts:37`、`apps/worker/src/flows/matchmakingRoom/rekey.ts:42-44`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: スナップショットは状態の全量で、差分の配信はありません。チャットも全量の再送です。

### 切断・復帰とハートビート

- サーバー側:
  - 本人の最後の接続が閉じると（`webSocketClose`／`webSocketError`）、`disconnected-at` を記録し、その席の `reconnectDeadline` を 30 秒後に設定して全員へスナップショットを送ります。同じ資格の接続がほかに残っていれば始めません。
  - 30 秒以内に `room.auth` で戻れば期限を消します。過ぎれば通信切れとして脱落・席の解放などを行います（ゲームごとの扱いは [play.md](play.md)）。
  - 切断の通知が届かなかった場合は、次のアクセスで接続の欠落を見つけて期限を始めます（`docs/architecture.md:91`）。
  - サーバーからの ping、`setWebSocketAutoResponse`、アイドルの打ち切りは使いません。
- クライアント側（`useRoomTransport`）:
  - ルームの GET、本人確認、接続、認証、準備、設定、開始、対局操作、チャットに各 10,000 ミリ秒の応答期限を設けます。スタンプも別枠で 10 秒です。
  - 期限を過ぎたら close を待たずに接続を捨て、全部の待ちを解除し、1 秒から倍々で最大 30 秒のバックオフで GET から取り直して再接続します。接続が落ち着いたら 1 秒へ戻します。結果の分からない操作は再送しません。
  - `pagehide` と部品の後始末では、ソケット・再試行・取得・待ちを止めます（明示の退室とは区別し、資格は残します）。履歴から戻った `pageshow` と表示の復帰では、GET・本人確認・再接続をやり直します。単に非表示になっただけでは切りません。
  - 取得と接続に世代を付け、遅れて届いた古いソケットの通知や中止した GET の結果は使いません。
- **根拠**: `apps/worker/src/durableObjects/gameRoom/connections.ts:49-123`、`apps/worker/src/durableObjects/gameRoom/storageKeys.ts:6`、`apps/web/src/features/room/useRoomTransport.ts:50`、`apps/web/src/features/room/useRoomTransport.ts:471-478`、`apps/web/src/features/room/useRoomTransport.ts:669-695`、`docs/development.md:321-327`、`docs/specs/room.md:143-147`
- **区分**: TetraBoard 固有（Tetra 共通候補: 再接続の部品）
- **引き継ぎの注意**: `pagehide` が発火しない終了や、close の通知がサーバーへ届かない場合の一定時間内の検出は保証していません（`docs/development.md:327`）。デプロイで DO が再起動すると全接続が切れ、クライアントの再接続で戻ります（`docs/architecture.md:88`）。

### チャットとスタンプの制限

- 人間の在室者だけが送れます。ミュート中は `muted` です。
- チャットとスタンプは `last-chat-at:<playerId>` を共有し、1 人 3 秒に 1 件です。検証、送信時刻、ルームの最終活動時刻を同じトランザクションで確定するので、複数タブや DO の作り直しでも制限は残ります。
- スタンプは保存しません。チャットは直近 100 件だけをルームに残し、閉じると消えます。
- **根拠**: `apps/worker/src/durableObjects/gameRoom/chat.ts:64-98`、`apps/worker/src/durableObjects/gameRoom/stamps.ts:15-54`、`packages/protocol/src/stamps.ts:13-14`、`docs/development.md:335`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 発言の通報と管理は HTTP です（[api.md](api.md)、[community.md](community.md)）。

## MatchmakingCoordinator

- 待機列のキーごとに 1 つです。HTTP の `/matchmaking/:game*` から RPC で呼びます。WebSocket は使いません。クライアントは 3 秒ごとに状態を取り直し、待機中は `heartbeatMs`（10 秒）ごとに `heartbeat` を送ります。待機の lease は 30 秒です。
- 保存は `state` の 1 キーに、待機（`waiting`）、成立した組（`groups`）、`nextSequence`、`cpuRetryAtMs` をまとめて置きます。取り消した操作は `ended:<operationId>` に印を残します。
- 書き込みはすべて `blockConcurrencyWhile` で直列にします。最初に安全のため 5 秒後の Alarm を置き、処理後に次の期限（待機の期限、レート幅の広がる時刻、CPU 補充の再試行、組の期限、資格の反映待ちの 1 秒後）の最も早い時刻へ置き直します。期限がなければ Alarm を消します。`alarm()` は `tick`（組み合わせと CPU の補充）です。
- 毎時の処理が全キーの `cleanupReleasedGroups` を呼び、解放済みの組を片付けます。
- 組が成立すると GameRoom の `prepareMatchmakingRoom` で専用ルームを用意し、CpuCapacity の空きを `availableSeats` で読みます。
- コンストラクターで旧計測の保存待ち（`matchmaking-analytics-pending:*`）を一度だけ消します。
- **根拠**: `apps/worker/src/durableObjects/matchmakingCoordinator/coordinator.ts:18-130`、`apps/worker/src/adapters/matchmaking/storage.ts:1-22`、`packages/contexts/matchmaking/src/domain/state.ts:60-67`、`packages/protocol/src/matchmaking.ts:3-12`、`apps/web/src/features/matchmaking/useMatchmaking.ts:200-205`、`apps/web/src/features/matchmaking/useMatchmaking.ts:320`、`apps/worker/src/scheduledMaintenance.ts:59-65`、`apps/worker/src/adapters/matchmaking/runtime.ts:33`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 待機と組の全体を 1 キーの値に入れて毎回読み書きします。`ended:*` を消す処理はありません。振る舞いは [play.md](play.md)。

## TournamentCoordinator

- 大会ごとに 1 つです。HTTP の大会の参加 API と管理の公開から RPC で呼びます。WebSocket は使いません。クライアントは 5 秒ごとに状態を取り直し、待機中は 10 秒ごとに継続（`PATCH /tournaments/:id/queue`）を送ります。待機の lease は 30 秒、入室猶予は 30 秒です。
- 保存は `state`（`key`、`waiting`、`groups`）の 1 キーと、取消の印 `cancel:<operationId>` です。読み込んだ `state.key` が呼び出しの大会と違えば例外にします。
- 書き込みは `blockConcurrencyWhile` で直列にします。D1 や RPC の副作用より先に 5 秒後の復旧の Alarm を予約し（既存の Alarm がそれより早ければそのまま）、失敗しても予約します。`alarm()` は `tick` で、状態がなければ Alarm を消します。
- 本人の状態（`status`）は直列化せずに読みます。公開の一覧・詳細は D1 から読み、終了後の確定が遅れていれば `refresh` を `waitUntil` で頼みます。
- 毎時の処理（`recoverTournaments`）でも復旧します。
- **根拠**: `apps/worker/src/durableObjects/tournamentCoordinator/coordinator.ts:9-158`、`apps/worker/src/adapters/tournament/storage.ts:1-27`、`packages/contexts/tournament/src/domain/queue.ts:30-40`、`apps/worker/src/routes/tournaments.ts:47-63`、`apps/web/src/features/tournaments/useTournament.ts:373-381`、`apps/web/src/features/tournaments/useTournament.ts:393-436`、`packages/protocol/src/tournaments.ts:9-21`、`apps/worker/src/scheduledMaintenance.ts:66`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: `confirm` の `accept` の引数は使われていません（`apps/worker/src/durableObjects/tournamentCoordinator/coordinator.ts:129`）。`cancel:*` を消す処理はありません。振る舞いは [play.md](play.md)。

## CpuCapacity

- ゲームごとの外部 AI の負荷の上限です。上限は次のとおりです。

| ゲーム | 対局数 | CPU 席 | 1 局の CPU 席 |
| --- | --- | --- | --- |
| `reversi` | 4 | 4 | 1 |
| `shogi` | 4 | 4 | 1 |
| `four-reversi` | 4 | 12 | 3 |
| `four-shogi` | 4 | 12 | 3 |

- 保存は `active:<roomId>`（`sequence`、`seats`）と `released:<roomId>`（解放した最新の番号）です。`reserve` はトランザクションの中で、解放済みの番号以下を拒み、同じ番号の再送を同じ結果で返します。`release` の後に届いた古い `reserve` も拒みます。
- Alarm はありません。GameRoom がジョブ（`external-cpu-capacity`）で予約と解放を再試行し、Alarm の中で対局中の枠を回復します。
- 上の 4 ゲーム以外の名前では例外です（五目並べ系は外部 AI を使わず、枠もありません）。
- **根拠**: `apps/worker/src/durableObjects/cpuCapacity.ts:1-63`、`apps/worker/src/adapters/room/cpuCapacity.ts:7-34`、`apps/worker/src/durableObjects/gameRoom/deadlines.ts:15-18`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 外部 AI の詳細は [cpu-ai-tools.md](cpu-ai-tools.md)。

## DO と D1 の整合

- 異なる保存先を 1 つのトランザクションで確定できないので、DO の中に「反映待ち」を同じトランザクションで書き、後から D1 へ反映して、成功したら消します。失敗は 5 秒後に再試行し、その時刻を Alarm の候補にします。回数の上限はありません。

| 反映するもの | DO の反映待ち | D1 の行き先 | 根拠 |
| --- | --- | --- | --- |
| 終局した対局（棋譜、戦績、Elo、大会の勝ち点） | `match-pending:*`、`shogi-match-pending:*`、`standard-shogi-match-pending:*` | 対局の表。Elo と勝ち点は棋譜の公開と同じ batch、skill は公開の直後 | `apps/worker/src/adapters/room/matchJob.ts:19-34`、`apps/worker/src/adapters/room/roomJobs.ts:71-89`、`docs/development.md:497` |
| ロビーの索引 | `room-index-pending`（更新番号つき） | ルームの索引。番号の比較で古い更新が新しい表示を上書きしない | `apps/worker/src/adapters/room/indexJob.ts:9-10`、`docs/architecture.md:105` |
| 席の台帳の後始末 | `account-cleanups` | `account_room_seats` など | `apps/worker/src/flows/accountSeats/types.ts:14` |
| ゲストの対局の引き継ぎ | `guest-match-claims-pending` | 対局の持ち主 | `apps/worker/src/flows/guestRegistration/claims.ts:7` |
| 大会ルームの状態 | `tournament-state-pending:*` | 大会の台帳 | `apps/worker/src/adapters/room/tournamentStateJob.ts:13` |
| CPU の枠 | `external-cpu-capacity` | （CpuCapacity の DO） | `apps/worker/src/adapters/room/cpuCapacity.ts:34` |

- **1 アカウント 1 席**: 通常ルームの席、レート戦の待機、大会の待機を合わせて 1 つです。D1 の `account_room_seats`、`matchmaking_wait_reservations`、`tournament_wait_reservations` への条件つき `INSERT ... SELECT ... WHERE` で守ります（トリガーは TB-130 で廃止）。D1 の予約と DO の確定は別なので、予約の操作 ID と DO の確定状態を照会し、取り消した入室は `cancelled-admission:*` で遅れた確定を拒みます。毎時の処理（`recoverAccountReservations`）が、中断して 30 秒を過ぎた予約を最終確認の古い順に最大 100 件調べ、DO が持っていなければ取消を記録してから D1 の予約を消します。
- **レートの保存待ちの台帳**: レート戦の開始時に、`elo_rating_pending`（通常将棋・リバーシ）か `skill_rating_pending`（四人リバーシ・四人将棋）へ `(game, account_id)` ごとに 1 行を予約します（`account_room_seats` の行から作る）。対局の保存でレートを反映したら消します。行が残る間は、全ゲームのレート戦の再検索を止め、画面に「前局の結果を保存しています」を出します。退会の処理でもこの 2 表を消します。
- **退会**: DO は `reconcileDeadlines` のたびに、D1 の削除待ちからこのルームに関わるアカウントを読み、`purgeAccount` で席と資格を消して接続を閉じ、D1 に完了を書きます。MatchmakingCoordinator と TournamentCoordinator にも `purgeAccount` があります。
- **利用イベント**: DO の中のイベントはトランザクションの確定後に Analytics Engine へ書きます（`TransactionUsageEvents`）。
- **根拠**: `docs/development.md:484`、`docs/architecture.md:207`、`docs/architecture.md:217`、`apps/worker/src/adapters/rating/tables.ts:3-27`、`apps/worker/src/adapters/rating/reader.ts:110-130`、`docs/specs/matchmaking.md:55-61`、`apps/worker/src/flows/accountPurge/requestDeletion.ts:48-49`、`apps/worker/src/durableObjects/gameRoom/deadlines.ts:58-68`、`apps/worker/src/durableObjects/gameRoom/createRuntime.ts:82`、`apps/worker/src/scheduledMaintenance.ts:58`
- **区分**: TetraBoard 固有（Tetra 共通候補: 1 アカウント 1 席の台帳、退会の消去の段取り）
- **引き継ぎの注意**: 反映待ちの再試行は無期限で、成功するまで DO を起こし続けます。D1 の障害が長いときの扱いは決まっていません。保存待ちは部屋を閉じても残るので、DO の名前（ルーム番号）を変える移行では、保存待ちの吸い出しが先に要ります。

## 食い違い・未決・見直し候補

### docs と実装の食い違い

- `docs/architecture.md:30` は「全ゲームとの同時参加禁止は D1 の条件付き予約と trigger」と書きます。席のトリガーは TB-130 で消え、今は条件つきの `INSERT ... SELECT ... WHERE` だけです（`docs/development.md:484`、`apps/worker/src/flows/accountSeats/fences.ts:81-104`）。
- `docs/architecture.md:12` の「SPA フォールバック」と実装の違いは [api.md](api.md) に書きました。

### 未決

- DO の class 名・binding・名前の付け方を作り直しでどう引き継ぐか。`migrations` の配列がなく `exports` だけで宣言しているため、class を変えるときの手順も未確認です（`apps/worker/wrangler.jsonc:52-63`）。
- 待機列のキーの数字が時計の設定と一致していません（`packages/protocol/src/matchmaking.ts:13-35`）。復旧のためにキーを保った経緯があり、作り直しでキーを付け直すかは未決です。
- 旧カジュアルの四人リバーシ待機列（`four-reversi:singles:v2:180000:0:casual-v1`）を残すか（`packages/protocol/src/matchmaking.ts:4`、`apps/worker/src/scheduledMaintenance.ts:63-64`）。

### 見直し候補

- MatchmakingCoordinator の `ended:<operationId>` と TournamentCoordinator の `cancel:<operationId>` を消す処理がなく、DO の storage に増え続けます（`apps/worker/src/adapters/matchmaking/storage.ts:10-15`、`apps/worker/src/adapters/tournament/storage.ts:15-20`）。
- 待機列と大会の状態を `state` の 1 キーに丸ごと入れ、操作のたびに全体を読み書きします。待機者が増えると重くなります（`apps/worker/src/adapters/matchmaking/storage.ts:4-9`、`apps/worker/src/adapters/tournament/storage.ts:4-14`）。
- WebSocket にサーバー側のハートビートがなく、close が届かない切断は次のアクセスまで検出しません（`apps/worker/src/durableObjects/gameRoom/connections.ts:49-100`、`docs/development.md:327`）。
- スナップショットとチャットは毎回全量の配信です（`apps/worker/src/durableObjects/gameRoom/snapshots.ts:38-69`、`apps/worker/src/durableObjects/gameRoom/chat.ts:51-62`）。
- 設定の個別コマンドと一括の `room.settings.apply` が並存しています（`packages/protocol/src/rooms.ts:1203-1232`）。
- 大会の `confirm` の `accept` が使われていません（`apps/worker/src/durableObjects/tournamentCoordinator/coordinator.ts:124-134`）。
- 旧計測の保存待ちの掃除（`legacy-analytics-purged`）は「フェーズ 6 の掃除で消す」対象です（`apps/worker/src/durableObjects/matchmakingCoordinator/coordinator.ts:24-32`、`apps/worker/src/adapters/room/state.ts:98-106`）。
