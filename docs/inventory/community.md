# コミュニティ（大会・チャット・掲示板・通報・フィードバック・お知らせ）

大会、ルームと大会のチャット、掲示板、通報とモデレーション、フィードバック、お知らせが、develop の 691195d8 時点で実際にどう動くかをまとめます。ベルの一覧と既読は [premium-puzzle-settings.md](premium-puzzle-settings.md)、管理画面の画面構成と KPI は [admin-analytics.md](admin-analytics.md)、大会の待機と Durable Object の通信は [realtime.md](realtime.md)、テーブルの詳細は [data.md](data.md) にあります。

## 大会

### 定義と公開

- 対象は四人リバーシ、四人五目並べ、四人将棋の 3 ゲームです。シングルス固定、人間 4 人、CPU 補充はありません。大会は新しい GameId ではなく、対象ゲームの対局の用途の 1 つです。
- 設定は、持ち時間（なし・1分・3分・5分・10分）と秒読み（なし・10秒・30秒）で、両方なしは拒否します。四人将棋だけ三人攻撃禁止 ON／OFF を選べます。
- ルール版は 2 種類あります。版 1（公開済みの古い大会）は、四人将棋・持ち時間なし・秒読み30秒・三人攻撃禁止 ON に固定です。新規の下書きは版 2 で、`settings_json` に設定を保存します。
- 入力: 大会名 1〜80 字、詳細と大会ごとの説明文は各 0〜2,000 字です。CRLF を LF にし、前後の空白を除いて、コードポイントで数えます。プレーンテキストだけを扱います。開始より終了が後でなければ拒否します。
- 状態はサーバー時刻と保存状況で決まります。`draft`（未公開）→ `upcoming`（開始前）→ `active`（開始 ≦ 現在 < 終了）→ `settling`（終了後、未確定）→ `finished`（`finalized_at_ms` あり）。表示名は「エントリー受付中」「開催中」「結果発表待ち」「結果発表」です。管理者が手動で状態を変える手段はありません。
- 公開: 版を照合し、未来の開始日時と、公開済みの最新大会の終了日時以降の開始を必須にします。公開時に大会番号（既存の最大 + 1、`/tournaments/:id` の数字）を振ります。番号は変えず、再利用しません。下書きの内部識別子は `key` で別です。
- 公開した時点でエントリー受付が始まります。予約公開、非公開化、削除、延期、中止はありません。公開後は日時、ゲーム、対局ルールを変えられず、名前、詳細、説明文だけ直せます。
- 運用: 大会が終わったら、同じゲームの翌週の大会を開催の 1 週間ほど前に公開します（`docs/runbooks/tournament-publishing.md:7`）。番号は開催順なので、先の大会を飛ばして公開すると、間の大会を後から公開できなくなります。

- **根拠**: `packages/protocol/src/tournaments.ts:7`、`packages/protocol/src/tournaments.ts:35`、`packages/protocol/src/tournaments.ts:89`、`packages/protocol/src/tournaments.ts:98`、`packages/protocol/src/rooms.ts:81`、`packages/contexts/tournament/src/domain/stage.ts:2`、`packages/contexts/tournament/src/use-cases/publish.ts:4`、`apps/worker/src/routes/tournamentsAdmin.ts:52`、`docs/specs/tournament.md:139`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 版 1 の大会の読み取りを残すこと。公開後の日時と機械条件を変更不可にすること。大会番号は公開順の連番で、開催時間の重なりと途中への追加を禁止する決まりがあります。

### エントリー

- エントリー・待機・対局ができるのは、プロフィール設定済みの登録者と、名前を設定したゲスト本人です。登録者は `profileInputSchema` を満たす必要があります。POST には `X-Legal-Consent` に現行の規約版が必要で、同意を記録します。
- エントリーは `upcoming` と `active` の間だけ受け付けます（途中参加可）。`(tournament_key, account_id)` の `INSERT OR IGNORE` なので、再送や複数タブで人数は増えません。新規と再送を応答で区別しません。退会済みとゲスト統合済みのアカウントは拒否します。
- エントリー取消はありません。待機の取消とは別です。
- 画面: 大会名と参加者を確かめる確認ダイアログの「エントリーする」で確定します。ログイン・登録・プロフィール設定から戻っただけでは登録しません。エントリーボタン由来の参加意図だけを保持し、戻ったときに受付可否を確かめ直してダイアログを開きます。ヘッダーの通常ログインではダイアログを出しません。

- **根拠**: `apps/worker/src/routes/tournamentsParticipation.ts:14`、`apps/worker/src/routes/tournamentsParticipation.ts:50`、`packages/contexts/tournament/src/use-cases/enroll.ts:6`、`apps/worker/src/adapters/tournament/entries.ts:21`、`docs/specs/tournament.md:43`、`docs/specs/tournament.md:66`
- **区分**: TetraBoard 固有（参加資格の判定は Tetra 共通候補（認証））
- **引き継ぎの注意**: エントリー API は新規と再送を区別しないため、計測の `tournament_entered` は画面側で「未エントリーと確かめていた状態からの成功」で数えています（`docs/adr/0024-tournament-cta.md` の計測）。

### 待機と組み合わせ、大会の対局

- 開催中の「対局する」で、大会ごとの Durable Object（`TOURNAMENT_COORDINATOR`、名前は大会の `key`）の待機列に入ります。待機者が 4 人以上になると、無作為に 4 人を選んで専用ルームを準備します。
- 主な時間: 待機継続は 10 秒ごと、最後の継続から 30 秒で失効。ルーム準備から 30 秒以内（大会終了時刻を超えない）に 4 人の接続が必要。4 人の認証済み接続の後、5 秒のカウントダウンで自動開始し、その間は時計を進めません。成立のダイアログは表示から 5 秒で自動入室します。準備に失敗して 4 人以上が残れば 5 秒後に抽選し直します。
- 同じアカウントは、全ルーム共通の 1 席制限と合わせて、待機・入室待ち・席を重複させません。ほかのルームや大会で対局・待機中なら拒否します。
- 操作元はタブ単位（`controllerId` とサーバーの世代）で管理し、別タブは「このタブで続ける」で明示的に引き継ぎます。引き継ぎ前のタブからの遅れた更新・取消・入室はサーバーで拒否します。リロードやタブを閉じるだけでは取消を送らず、30 秒の期限で回収します。
- 実開始が終了日時以降なら開始しません。失敗・未開始の対局には勝ち点も対局数も付けません。成立しなかったときは、取消・未接続の本人を外し、接続できた参加者を待機へ戻します。
- 大会ルームでは、通常の参加（`tournament_required`）、CPU 追加、設定変更、同じ 4 人の直接再戦、四人将棋の合意引分を拒否します。毎局、待機列へ戻ります。公開観戦、棋譜保存、通常の対人戦績、バッジの対象にはなります。
- 終了日時までに始まった対局は、終了後も最後まで得点の対象です。対局の台帳（`tournament_matches` の `reserved`・`playing`・`saving`・`saved`・`aborted`）で追跡します。
- 待機中の文言、非表示のタブでの 5 秒ごとの確認、タブタイトルの「【対戦相手が集まりました】」、参加音、失効時の警告は `docs/specs/tournament.md:94` から `docs/specs/tournament.md:127` のとおりです（TB-148、TB-149、TB-210）。

- **根拠**: `packages/protocol/src/tournaments.ts:7`、`packages/contexts/tournament/src/domain/queue.ts:62`、`packages/contexts/tournament/src/use-cases/enqueue.ts:8`、`packages/contexts/tournament/src/use-cases/heartbeat.ts:11`、`packages/contexts/tournament/src/use-cases/tick.ts:10`、`packages/contexts/tournament/src/use-cases/tick.ts:111`、`apps/worker/src/durableObjects/tournamentCoordinator/coordinator.ts:151`、`apps/worker/src/routes/tournamentsParticipation.ts:92`、`packages/contexts/room/src/use-cases/join.ts:37`、`docs/rules/four-shogi.md:15`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 待機・入室待ち・開始予約を Durable Object で直列化し、HTTP のメモリだけで待機を持たないこと。待機の取消を時刻だけで決めず、操作の世代を照合すること。ブラウザが非表示のタブのタイマーを間引くため、非表示が長いと待機が切れる既知の制約があります（`docs/specs/tournament.md:100`）。

### 勝ち点と順位

- 勝ち点は 1/12 点単位の整数で持ちます。1位 48、2位 24、3位 12、4位 0（4点・2点・1点・0点）。
- 同順位は占める順位の点を均等に分けます。4 人引き分けは各 21 単位（1.75 点）、3 人同率 1 位は各 28 単位（7/3 点）、3・4 位の同時脱落は各 6 単位（0.5 点）です。
- 順位の比較: 対局ありが先 → 勝ち点 → 四人将棋だけ累計撃破数 → 平均順位（順位合計 × 相手の対局数の交差積）。すべて同じなら同順位で、次の順位は人数分飛ばします。同順位内の並びは `username` の `localeCompare` です。0 局は順位なし（「未対局」）。
- 撃破数は、受理した着手で新たに詰んだ相手の数です。投了・退室・時間切れ・切断・合法手なしは含めません。
- 表示: 勝ち点は最大小数 2 桁、平均順位は小数 2 桁です。比較に丸めた値は使いません。
- 順位表は上位 5 位と本人を出し、5 位の同順位は全員含めます。「全員を見る」で未対局者も出ます。`includeProfiles=1` のときだけ公開プロフィール ID を返します。

- **根拠**: `packages/protocol/src/tournaments.ts:313`、`packages/protocol/src/tournaments.ts:340`、`packages/protocol/src/tournaments.ts:355`、`packages/contexts/tournament/src/domain/ranking.ts:2`、`packages/contexts/tournament/src/domain/result.ts:23`、`packages/contexts/tournament/src/domain/standings.ts:26`、`docs/specs/tournament.md:131`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 浮動小数で勝ち点や平均順位を比べないこと。同じ順位計算が protocol と context の 2 か所にあります（見直し候補を参照）。

### 結果の確定、表彰の通知、優勝の称号

- 確定の条件: 公開済み、未確定、終了日時を過ぎている、台帳に `reserved`・`playing`・`saving` が 0 件。確定と同じ batch で、各エントリーの `final_rank`、表彰の通知、`finalized_at_ms` を書きます。batch の各文は、未解決の対局がないこと、エントリー数が読んだときと同じこと、未確定であることを条件にします。
- 確定は Durable Object の Alarm（未確定の間は 5 秒ごとに再試行）、公開 API の読み取り後の `waitUntil`、毎時の `tournaments` の回復処理で動きます。
- 通知: 1 位と 2 位で 1 局以上対局したアカウント本人へ、ベルの「大会結果」を作ります。同率は全員です。1 位が複数なら 2 位は存在しないので、準優勝の通知はできません。0 局の大会（対局不成立）は表彰なしです。
- 確定後は得点の追加、手動の優勝者指定、順位の編集はできません。
- 優勝の称号: 公開プロフィールとマイページに「🏆 大会優勝」（2 回以上は「×N」）を出します。数えるのは、公開済みで確定した大会で `final_rank=1` かつ 1 局以上の、本人の有効なエントリーです。押すと「大会の優勝歴」を新しい大会番号順に出します。ゲストの優勝歴は連携時にエントリーと一緒に移ります。

- **根拠**: `packages/contexts/tournament/src/use-cases/finalize.ts:3`、`apps/worker/src/adapters/tournament/finalization.ts:8`、`apps/worker/src/scheduledMaintenance.ts:67`、`apps/worker/src/routes/tournaments.ts:47`、`apps/worker/src/adapters/tournament/playerTournamentWinsSql.ts:4`、`README.md:556`
- **区分**: TetraBoard 固有（通知の作成は Tetra 共通候補（通知））
- **引き継ぎの注意**: 保存待ちを未解決のまま確定しないこと。確定した順位と表彰は、退会後も「退会したプレイヤー」と仮アイコンで残し、次の順位を繰り上げません。

### 大会の画面と導線

- `/tournaments`（全ゲームの一覧）と `/tournaments/:id`（詳細）。Worker が D1 から初期 HTML を作り、検索とサイトマップへ載せます（[seo-brand-legal.md](seo-brand-legal.md)）。公開 API は内部アカウント ID、メール、資格、下書きを返しません。
- 一覧は開始日時の新しい順、同時刻は大会番号の大きい順に 20 件ずつです。ホームは全ゲーム、各ゲームのロビーは対象ゲームだけです。
- 各ゲームのロビーの「大会」（開催中と、終了から 24 時間未満の終了大会）と「次回の大会」（開催前のすべて）、767px 以下の次回大会の案内、共通ヘッダーの「大会開催中」は `docs/specs/tournament.md:56` から `docs/specs/tournament.md:71` のとおりです。
- 大会への導線（TB-209）: 四人用ゲームのオンライン対局と練習対局の結果ダイアログに「次の大会」カードを出し、総合ロビーに各ゲームの次の大会の帯（最大 3 件）を出します。次の大会は、開催中（終了の近い順）を先に、なければ開催前（開始の近い順、同時刻は番号の小さい順）からゲームごとに 1 件選びます。結果ダイアログは開いたときに 1 回だけ取得します。表示・押下・エントリーを `tournament_cta_viewed`、`tournament_cta_clicked`、`tournament_entered` で計測します。
- 取得の間隔: 大会詳細、順位表、一覧、ロビーの大会、ヘッダーの開催中は、表示中だけ 5 秒ごとに取得し直します。対局・観戦・棋譜の画面では大会の公開情報を取得しません。通信は 10 秒で打ち切ります。
- 開催中・結果発表待ちの詳細には「進行中の部屋」（その大会の対局中の公開ルーム、観戦ボタンだけ）を出します。

- **根拠**: `apps/worker/src/routes/tournaments.ts:64`、`apps/worker/src/routes/tournaments.ts:83`、`apps/worker/src/routes/tournaments.ts:116`、`apps/worker/src/tournamentPages.ts:138`、`packages/protocol/src/tournaments.ts:181`、`apps/web/src/features/tournaments/ResultTournamentCard.tsx`、`apps/web/src/features/tournaments/TournamentLobbyBand.tsx`、`apps/web/src/features/tournaments/ActiveTournamentProvider.tsx:67`、`apps/web/src/features/tournaments/tournamentRequest.ts:10`、`docs/specs/tournament-cta.md:16`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 導線は次の大会が公開されている間しか出ないため、公開の運用（1 週間前）とセットです。2 人用ゲームの結果には四人用ゲームの大会を出しません（2026-12-09 の開発者の決定）。

### 大会の管理

- `/admin/tournaments`（50 件ずつ）で下書きの作成と編集、プレビュー、公開を行います。保存と公開は `version` を照合し、競合は 409 で入力を残します。
- エントリー者一覧（大会ごと、50 件ずつ、名前・公開 ID で検索）: アイコン、現在の名前、公開 ID、エントリー日時、待機／入室待ち／対局の状態、対局数、勝ち点、撃破数、順位を出します。状態は Durable Object から取ります。
- 代理エントリー、参加者の削除、得点の修正、CSV 出力はありません。
- 管理 API は管理者認証、同一オリジン、`no-store` を使います（[admin-analytics.md](admin-analytics.md)）。

- **根拠**: `apps/worker/src/routes/tournamentsAdmin.ts:33`、`apps/worker/src/routes/tournamentsAdmin.ts:91`、`apps/admin/src/Tournaments.tsx`、`docs/specs/tournament.md:141`
- **区分**: Tetra 共通候補（運営）。大会の中身は TetraBoard 固有
- **引き継ぎの注意**: 特になし

### 大会の保存と退会

- 大会定義、エントリー、対象対局との関連、確定結果は期限なしで保持します。ルームの閉鎖や個別計測の 90 日期限とは別です。
- 退会時は、待機と参加資格を無効にし、エントリー者一覧、確定前の順位表、本人集計から外します。確定済みの順位表と表彰は「退会したプレイヤー」と仮アイコンにし、公開 ID とプロフィールへのリンクを出しません。順位は変えません。
- ゲストの統合では `tournament_entries.account_id` を統合先へ付け替えます。同じ大会に統合先もエントリー済みなら、自動で合算せず競合として扱います。

- **根拠**: `packages/contexts/tournament/src/domain/standings.ts:3`、`apps/worker/src/adapters/tournament/guestMergeWrites.ts:8`、`apps/worker/src/durableObjects/tournamentCoordinator/coordinator.ts:136`、`docs/specs/tournament.md:159`、`README.md:339`
- **区分**: TetraBoard 固有（退会の流れは Tetra 共通候補（認証））
- **引き継ぎの注意**: 退会と遅延保存が競合しても、旧名・画像・本人索引・待機を復活させないこと。

## チャット

### ルームのチャット

- 対局部屋ごとの共通チャットです。送れるのはルームの人間の参加者だけで、観戦者は閲覧だけです。待機中・対局中・再戦待機中に送れ、再戦にも引き継ぎます。
- 新規投稿は 1 件 100 字以内（書記素で数える）。前後の空白を除いて 1 字以上。URL を拒否します。保存済みの旧投稿は 200 字まで読めます。
- 送信間隔は、同じ参加者のスタンプと合わせて 3 秒に 1 件です。
- 投稿と入退室などのシステム発言を合わせて直近 100 件を Durable Object のストレージに持ち、再接続した人にも配ります。部屋の閉鎖で削除します。D1 には保存しません。
- 自分の画面で任意の送信者の発言を非表示にできます（システム発言は対象外）。
- 他人の新着は 3 秒の toast で知らせます。

- **根拠**: `apps/worker/src/durableObjects/gameRoom/chat.ts:64`、`packages/protocol/src/rooms.ts:932`、`packages/protocol/src/stamps.ts:13`、`apps/worker/src/adapters/room/lifecycleStorage.ts:28`、`docs/specs/room.md:295`、`docs/specs/room.md:305`
- **区分**: TetraBoard 固有（ルームのチャット部品は Tetra 共通候補（UI））
- **引き継ぎの注意**: 送信停止（ミュート）は部屋単位で、部屋の閉鎖で消えます。

### 大会チャット

- 大会詳細の「大会ルール」の直後に置く、大会ごとの公開チャットです。誰でも読めます（未ログインは匿名で読み取り可）。投稿できるのは、その大会に有効なエントリーがある本人（名前設定済みゲストを含む）だけです。
- 受付期間: 公開後から、結果確定の 24 時間後まで。終了時刻では閉じません。締切後は 403「チャットの投稿受付は終了しました。」です。
- 本文はルームのチャットと同じ規則（100 字以内、URL 不可）です。本人の投稿は全大会・全タブ・全端末を合わせて 10 秒に 1 件（429 で `availableAtMs` を返す）。
- 再送: `requestId` で再送を照合し、同じ投稿を重ねて保存しません。本文が違う再送は 409 です。
- 保持: 投稿から 7 日、かつ大会ごとの最新 500 件。初回 50 件、`before` で過去分を取得します（`limit` は 50〜500）。毎時の処理で 7 日を過ぎた投稿と退会者の投稿を消します。
- 運営: 全大会共通の受付停止と、大会ごとの受付停止（`chat_accepting`）。本人ごとの投稿停止は全大会共通です。投稿の削除は物理削除です。停止と再開で締切は延びません。
- 画面: 表示中は 5 秒ごとに取得します。入力途中の本文は大会ごとに `sessionStorage`（`tetraboard:tournament-chat:{id}:draft`）、非表示にした送信者は `localStorage`（`tetraboard:lobby-chat:hidden`）に送信者の公開 ID で保存します。IME 変換中の Enter では送りません。
- 画像、メンション、リアクション、通知音、結果の自動投稿はありません。

- **根拠**: `apps/worker/src/routes/lobbyChatRoutes.ts:72`、`apps/worker/src/routes/lobbyChatRoutes.ts:101`、`apps/worker/src/routes/lobbyChatQuery.ts:4`、`packages/contexts/community/src/domain/chat.ts:3`、`apps/worker/src/adapters/community/chatStore.ts:94`、`apps/worker/src/adapters/community/chatCleanup.ts:3`、`apps/worker/src/adapters/community/chatModeration.ts:37`、`apps/web/src/features/lobby/LobbyChat.tsx:12`、`apps/web/src/features/lobby/useLobbyChat.ts:107`、`docs/specs/tournament.md:76`
- **区分**: TetraBoard 固有（投稿の受付・停止・再送照合の仕組みは Tetra 共通候補（運営））
- **引き継ぎの注意**: テーブル名（`lobby_chat_*`）、管理 API（`/admin/lobby-chat`）、画面部品（`features/lobby/LobbyChat.tsx`）の名前は、廃止した総合ロビーの公開チャット β（TB-247）の名残で、今は大会チャット専用です。ゲスト統合では投稿、再送台帳、通報、送信間隔、停止を統合先へ移します（`README.md:338`）。

### 本文のフィルタ

- 自動のフィルタは URL の検出だけです。`https?://`、`www.`、`英数字.英字2字以上` の形を含む本文を拒否します。ルームのチャット、大会チャット、ルーム名で共通です。
- NG ワードの辞書や自動の不適切語判定はありません。暴言、嫌がらせ、個人情報、広告は規約で禁止し、通報と運営の削除で対応します。
- 掲示板は URL を一律に拒否せず、TetraBoard の中の公開棋譜、大会、ルームの URL だけ許可します（掲示板の節）。

- **根拠**: `packages/protocol/src/rooms.ts:29`、`packages/protocol/src/rooms.ts:932`、`apps/worker/src/routes/boardInput.ts:36`、`docs/specs/room.md:308`、`README.md:341`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: URL の正規表現は、`node.js` のような URL でない語も弾きます。

## 掲示板

### 投稿、返信、いいね

- 全 6 ゲームのゲームごとのタイムライン `/games/:gameId/posts` と、全ゲームの一覧 `/posts`、投稿の詳細 `/posts/:番号`。閲覧は誰でもできます。
- 投稿・返信・いいねは、ログインとプロフィール設定を終えた登録者だけです。ゲストは 403「掲示板の投稿やいいねにはアカウント登録が必要です。」です。
- 本文は前後の空白を除いて 1〜1,000 字（書記素）、改行可。URL は TetraBoard の公開棋譜、大会、ルーム（招待形 `?invite=`、観戦形 `&watch=1` を含む）だけ許可します。画像は付けられません。
- 棋譜の局面を 1 件だけ添付できます（同じゲームの公開棋譜、局面番号 `position`）。返信欄からの添付の入口はまだありません。
- 投稿と返信を合わせてアカウントごとに 30 秒に 1 件。`requestId` で再送を照合し、内容が違う再送は 409 です。
- 返信は 1 段だけ。編集はできません。本人は自分の投稿と返信を削除できます。
- いいねは自分の投稿にもでき、取り消せます。数は公開し、誰が押したかは出しません。通知しません。
- 全体の受付（`board_settings.accepting`）は、マイグレーションの初期値が停止です。管理画面から開きます。

- **根拠**: `apps/worker/src/routes/boardRoutes.ts:166`、`apps/worker/src/routes/boardRoutes.ts:232`、`apps/worker/src/routes/boardRoutes.ts:250`、`apps/worker/src/routes/boardInput.ts:14`、`packages/protocol/src/boardDraft.ts:7`、`packages/contexts/community/src/domain/board.ts:1`、`packages/contexts/community/src/use-cases/board.ts:38`、`apps/worker/migrations/0059_board.sql:47`、`docs/specs/board.md:16`
- **区分**: TetraBoard 固有（投稿・いいね・通報の仕組みは Tetra 共通候補（運営））
- **引き継ぎの注意**: 本番の受付状態は未確認です。添付なしの再送は、添付の導入前に保存した本文のハッシュとも照合できる形にしています（`packages/contexts/community/src/use-cases/board.ts:45`）。

### 削除された投稿の表示と一覧

- 本人の削除、運営の削除、退会で同じ扱いです。返信（削除されていないもの）が 0 件の投稿は一覧から消え、詳細は 404。1 件以上なら「削除された投稿」の枠と日時、返信の数だけを残します。
- 一覧は新しい投稿が上、返信が付いても順は変わりません。20 件ずつ（`limit` 1〜20）、`nextCursor` を `before` へ渡します。返信は古い順に 50 件ずつ。
- 詳細の読み取りが一時的に失敗したときは HTTP 503 を返します（大会ページは 200 と `noindex`）。
- 768px 以上のゲームロビーに「みんなの投稿」（新しい 3 件）を出します。
- 自分の投稿に返信が付くと、ベルに「返信」の通知を作ります（[premium-puzzle-settings.md](premium-puzzle-settings.md)）。

- **根拠**: `packages/contexts/community/src/domain/board.ts:7`、`apps/worker/src/adapters/community/boardReads.ts:22`、`apps/worker/src/boardPages.ts:148`、`docs/specs/board.md:29`、`docs/specs/board.md:136`、`docs/specs/board.md:148`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 投稿の番号（`board_post_numbers`）と UUID の投稿 ID は別で、旧 UUID の URL は 404 です。

### 検索への公開

- 本番だけ、削除されておらず、投稿から 24 時間を過ぎ、返信 1 件以上または本文 50 字以上の詳細を index し、`/sitemap-posts.xml` に載せます。それ以外は `noindex, follow`。タイムラインは常に `noindex, follow` です。
- 方式の判断（Worker が D1 から HTML を作る、503 を返す理由、返信 50 件）は ADR 0015 にあります。詳細は [seo-brand-legal.md](seo-brand-legal.md) です。

- **根拠**: `packages/contexts/community/src/domain/board.ts:12`、`apps/worker/src/boardPages.ts:85`、`docs/adr/0015-board-post-pages.md:31`、`docs/specs/board.md:183`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: いいねの数を index の条件に使わないこと（別アカウントで増やせるため）。

## 通報とモデレーション

### 通報の受け付け

| 対象 | 通報できる人 | 上限 | 重複 | 理由 |
| --- | --- | --- | --- | --- |
| ルームのチャット | その部屋の参加者と観戦者（参加資格または観戦トークン） | 同じ部屋の同じ通報者は 3 秒に 1 件 | 同じ発言は 409 | なし |
| 大会チャット | ログインした本人（サーバーはプロフィール設定と名前設定を確かめない） | アカウントごとに直近 1 時間で 5 件 | 同じ発言は 200「通報を受け付けています。」で数えない | なし |
| 掲示板の投稿と返信 | ログインした本人（サーバーはプロフィール設定と名前設定を確かめない） | アカウントごとに直近 1 時間で 5 件 | 同じ投稿は 200 で数えない | 晒し・嫌がらせ、暴言、スパム・宣伝、個人情報、その他 |

- 上限超過と対象なしは同じ 429 です（「投稿が見つからないか、通報回数の上限に達しています。」など）。
- システム発言は通報できません。

- **根拠**: `apps/worker/src/routes/roomReportRoutes.ts:37`、`apps/worker/src/durableObjects/gameRoom/reports.ts:9`、`apps/worker/src/adapters/community/reports.ts:49`、`packages/contexts/community/src/domain/reports.ts:1`、`packages/contexts/community/src/use-cases/reportLimits.ts:1`、`apps/worker/src/routes/lobbyChatRoutes.ts:143`、`apps/worker/src/routes/boardRoutes.ts:232`、`packages/protocol/src/board.ts:114`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: ルームのチャットの通報だけ上限の決まりが違います（見直し候補）。

### 運営の操作

- ルームのチャット: 管理画面はありません。`MODERATOR_TOKEN` を Bearer で渡す API（`GET /admin/reports`、20 件ずつ、`POST /admin/reports/:id/actions`）で、却下、削除、その部屋での送信停止、削除と停止を行います。部屋が別の世代に変わっていれば 409 です。
- 大会チャット（管理画面「大会チャット」、`/admin/lobby-chat`）: 通報の一覧（7 日以内、最大 500 件、大会で絞り込み可）、投稿の削除、送信者の投稿停止と解除、全体または大会ごとの受付停止、対応済みにする。
- 掲示板（管理画面「掲示板」、`/admin/board`）: 通報の一覧（7 日以内、最大 500 件）、投稿の削除（ID か番号）、投稿者の投稿停止と解除、全体の受付停止、対応済みにする。運営の削除は本文と添付を消して `deleted_at_ms` を入れ、期限内の通報に削除日時を記録します。
- ルーム名: 管理画面から部屋番号を指定して消せます（`POST /admin/rooms/:code/room-name/clear`）。
- アカウント全体の利用停止（BAN）はありません。止められるのは、大会チャットと掲示板それぞれへの投稿と、ルーム単位のチャット送信だけです。

- **根拠**: `apps/worker/src/routes/roomReportRoutes.ts:70`、`packages/contexts/community/src/use-cases/reports.ts:62`、`apps/worker/src/durableObjects/gameRoom/reports.ts:32`、`apps/worker/src/routes/lobbyChatRoutes.ts:159`、`apps/worker/src/adapters/community/chatModeration.ts:37`、`apps/worker/src/routes/boardAdminRoutes.ts:23`、`apps/worker/src/adapters/community/boardModeration.ts:48`、`apps/worker/src/routes/roomAdminRoutes.ts:11`、`packages/protocol/src/board.ts:154`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: `MODERATOR_TOKEN` は通報 API 専用の秘密で、管理画面の認証には使いません（`docs/development.md:1426`）。未設定なら 503 です。

### 保存期間

| データ | 期間 | 消し方 |
| --- | --- | --- |
| ルームのチャット | 直近 100 件、部屋の閉鎖まで | 閉鎖時に Durable Object から削除 |
| ルームのチャットの通報（`reports`） | 通報から 7 日 | 期限で読み取りから外し、毎時削除 |
| 大会チャットの投稿と再送台帳 | 7 日、大会ごとに最新 500 件 | 毎時削除。500 件超は投稿時に削除 |
| 大会チャットの通報 | 通報から 7 日 | 毎時削除 |
| 掲示板の投稿と返信 | 期限なし | 本人・運営・退会で本文を消す |
| 掲示板の通報 | 通報から 7 日 | 毎時削除 |
| フィードバック | 受付から 180 日 | 毎時削除（下記） |
| 大会の定義・エントリー・結果 | 期限なし | なし |

- 毎時の処理は cron `0 * * * *` です。退会者が送った通報は通報者を消し、退会者の発言への通報は名前を「退会したプレイヤー」にして残します。

- **根拠**: `apps/worker/wrangler.jsonc:68`、`apps/worker/src/scheduledMaintenance.ts:50`、`apps/worker/src/adapters/community/chatCleanup.ts:3`、`apps/worker/src/adapters/community/boardCleanup.ts:3`、`apps/worker/src/adapters/community/reports.ts:135`、`docs/specs/room.md:312`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: 物理削除は最大で約 1 時間遅れます。期限は読み取りの条件でも守っています。

## フィードバック

### 不具合・ご意見

- 全ロビー、全ゲームのルーム情報、ルーム・棋譜の取得エラー画面、`/feedback` から送れます。ルームではダイアログで開き、対局は進み続けます。ゲスト、登録者、プロフィール未完了の人が送れます。
- 種別は不具合（`bug`）、機能の要望（`request`）、その他のご意見（`opinion`）。内容 1〜2,000 字、期待・目的は任意 500 字、再現手順は不具合だけ任意 1,000 字です（前後の空白を除き、書記素で数える）。技術情報（画面種別、ゲーム、ブラウザ、画面サイズ、ビルド、ルームでは部屋番号・世代・局 ID）は不具合だけ付けられます。
- 画像は任意で 1 枚。画面で長辺 1,600px 以内の静止 WebP に変換し、1MiB 以内にします。サーバーは WebP の構造を検査し、EXIF・XMP・ICC・アニメーションを拒否します。画像は R2（`OBJECT_STORAGE`）に置きます。
- 送信上限（固定窓、UTC の UNIX 時刻基準）: 投稿者ごとに 10 分で 5 件と 24 時間で 20 件、ブラウザごとに同じ、IP ごとに 10 分で 30 件。超えると 429 と `Retry-After: 600` です。
- 識別: ログインしていればアカウント、していなければ専用 Cookie `tetraboard-2026.feedback`（HttpOnly、180 日）のブラウザです。IP と識別子は `FEEDBACK_HASH_SECRET`（32 字以上、未設定なら 503）で HMAC したものだけを保存します。運営とテストのアカウントの投稿は `internal` にします。
- `submissionId` で再送を照合し、同じ内容は重ねて登録しません。内容が違えば 409 です。D1 と画像の保存が終わって `ready` になってから完了とします。
- 公開の要望一覧、投票、返信、履歴、メール通知はありません。

- **根拠**: `apps/worker/src/routes/feedbackRoutes.ts:41`、`apps/worker/src/routes/feedbackInput.ts:8`、`packages/protocol/src/feedback.ts:42`、`packages/contexts/community/src/domain/feedback.ts:13`、`packages/contexts/community/src/domain/feedbackImages.ts:1`、`packages/contexts/community/src/use-cases/submitFeedback.ts:33`、`README.md:602`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: 文章と画像はブラウザの永続ストレージに保存しません。

### 終局後の星評価

- 全 6 ゲームで、本人が参加した局が全体として終局し、結果ダイアログを閉じた後に、星 1〜5 と任意のコメント（2,000 字）のダイアログを出します。観戦者と途中脱落だけのときは出しません。
- 一度表示したら `localStorage` の `tetraboard:post-game-feedback-shown` に記録し、以後は出しません（ブラウザ単位、全ゲーム共通）。保存できなければ出しません。
- 保存先は通常のフィードバックと同じで、種別 `opinion`、`rating`、`opponent`（CPU が 1 人でもいれば `cpu`、ほかは `human`）を付けます。`game` は個別ゲーム必須、期待・目的は空です。

- **根拠**: `apps/web/src/features/feedback/usePostGameFeedback.ts:4`、`apps/web/src/features/feedback/PostGameFeedbackDialog.tsx`、`packages/protocol/src/feedback.ts:57`、`README.md:608`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: 星評価のない古い投稿を星ゼロや対人戦として補わないこと。

### 管理と保存

- `/admin/feedback` で 50 件ずつ新着順に表示し、投稿者区分、対戦区分、星、種別、対象、状態、優先度、テーマで絞り込めます。状態は未確認・確認中・対応予定・対応中・完了・見送り・迷惑投稿、優先度は高・通常・低です。テーマ（1〜80 字）、運営メモ（4,000 字）、GitHub Issue の URL を記録できます。見送りはメモ、完了は本番公開の確認が必須です。更新は `version` で競合を検出し、変更前後を履歴に残します。
- 集計（`/admin/feedback/summary`）: テーマごとの投稿数と報告者数、未確認件数、最古の未確認の経過時間、初回確認時間の中央値。
- 保存: 受付から 180 日で閲覧と集計から外し、毎時の処理で本文、画像、履歴を消します。運営の削除はすぐ非表示にし、物理削除は同じ処理で行います。24 時間たっても `ready` にならない受付と、どこからも参照されない画像も消します。投稿者が退会したら期限前でも消します。

- **根拠**: `apps/worker/src/routes/feedbackAdminRoutes.ts:61`、`apps/worker/src/routes/feedbackAdminRoutes.ts:75`、`apps/worker/src/routes/feedbackAdminRoutes.ts:151`、`packages/protocol/src/feedback.ts:125`、`packages/contexts/community/src/domain/feedback.ts:3`、`packages/contexts/community/src/use-cases/cleanupFeedback.ts:13`、`apps/worker/src/adapters/community/feedbackCleanup.ts:4`、`README.md:627`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: 特になし

## お知らせ

### 記事とロビー掲載

- `/updates` は公開記事を 20 件ずつ（日付、種別、タイトル、説明文の 1 行目）、`/updates/:id` は全文です。誰でも見られ、検索対象にしません。
- `/admin/announcements` で 50 件ずつ、作成と編集ができます。タイトル 1〜80 字、説明文 1〜2,000 字（CRLF を LF にし、前後の空白を除いてコードポイントで数える）、日付、種別（改善・新機能・大会告知・その他）、公開状態、ロビーの掲載先。削除はなく、公開をやめるときは非公開にします。予約公開、固定表示、自動の掲載終了はありません。
- 並びは日付、登録日時、ID の降順です。日付は表示と並びにだけ使います。
- ロビーの掲載先は全 6 ゲームから複数選べます。各ゲームのロビーには、そのゲームを掲載先に持つ最新の公開記事 1 件（タイトル、説明文の 1 行目、「お知らせへ」）を出します。
- 保存は `version` を照合し、記事と掲載先を同じ batch で書きます。
- 記事を初めて公開したときだけ、全体通知（`notification_events` の `announcement`、宛先は全員）を 1 件作ります。編集や再公開では増やしません。

- **根拠**: `apps/worker/src/routes/announcementRoutes.ts:71`、`apps/worker/src/routes/announcementRoutes.ts:95`、`packages/protocol/src/announcements.ts:27`、`packages/contexts/community/src/use-cases/announcements.ts:26`、`apps/worker/src/adapters/community/announcements.ts:45`、`apps/admin/src/Announcements.tsx:259`、`README.md:633`
- **区分**: Tetra 共通候補（通知／運営）
- **引き継ぎの注意**: ベルの一覧、既読、未ログイン時の既読（`localStorage` の `tetraboard:notification-reads`）は [premium-puzzle-settings.md](premium-puzzle-settings.md) を参照してください。

## 食い違い・未決・見直し候補

### docs と実装の食い違い

- 大会への導線は実装済みです（#672、#673、計測と管理画面の KPI も含む）が、仕様は「実装前」「実装（TB-209 の PR 3）が入るまでは、今のとおり開催中の大会だけを出します。」のままです。docs: `docs/specs/tournament-cta.md:5`、`docs/specs/tournament-cta.md:70`。実装: `apps/web/src/features/tournaments/TournamentLobbyBand.tsx`、`apps/web/src/features/tournaments/ResultTournamentCard.tsx`、`apps/admin/src/Kpi.tsx:314`。
- お知らせのロビー掲載先は、README では「四人リバーシ・四人将棋・リバーシ」から選ぶとありますが、実装は全 6 ゲームから選べます。docs: `README.md:641`。実装: `packages/protocol/src/announcements.ts:34`、`apps/admin/src/Announcements.tsx:259`。
- フィードバックの識別は、README では「ゲストなら専用 Cookie のブラウザ」ですが、実装はゲストのアカウントにログインしていればアカウントで識別し、Cookie はアカウントがないときだけ使います。docs: `README.md:625`。実装: `apps/worker/src/routes/feedbackRoutes.ts:67`。
- 四人将棋のルール文書は、大会の配点と順位を「README を正本にします」としていますが、今の正本は `docs/specs/tournament.md` です。また「登録済みの人間4人」とありますが、名前設定済みのゲストも参加できます。docs: `docs/rules/four-shogi.md:19`、`docs/rules/four-shogi.md:23`。実装: `apps/worker/src/routes/tournamentsParticipation.ts:19`。
- 掲示板の通報は「名前設定済みのゲストと、ログインとプロフィール設定を完了した登録者」とありますが、サーバーは退会済みと統合済みのアカウントを拒むだけで、プロフィール設定とゲストの名前設定を確かめません。大会チャットの通報も同じです。docs: `docs/specs/board.md:160`、`docs/specs/tournament.md:87`。実装: `apps/worker/src/routes/boardRoutes.ts:232`、`apps/worker/src/adapters/community/boardReports.ts:14`、`apps/worker/src/adapters/community/chatReports.ts:6`。
- 大会の同順位内の表示順を、仕様は「現在の公開 ID 順」としています。実装は `username` の `localeCompare` で、公開 ID が `username` を指すかは文書から確定できません（未確認）。docs: `docs/specs/tournament.md:133`。実装: `packages/protocol/src/tournaments.ts:340`。

### 未決

- 掲示板の全体の受付が本番で開いているかは未確認です（マイグレーションの初期値は停止）。`apps/worker/migrations/0059_board.sql:47`。
- アカウント全体の利用停止の手段がありません。Tetra の共通運営で要るかは未決です。`apps/worker/src/routes/boardAdminRoutes.ts:28`、`apps/worker/src/routes/lobbyChatRoutes.ts:168`。
- 掲示板と大会の連携（投稿に大会を付けて大会詳細に出す）は「利用状況を見てから加える」とされ、未着手です。`docs/specs/board.md:207`。

### 見直し候補

- ルームのチャットの通報は管理画面がなく、`MODERATOR_TOKEN` の API でしか扱えません。大会チャットと掲示板には管理画面があります。`apps/worker/src/routes/roomReportRoutes.ts:70`、`README.md:592`。
- 通報の上限が対象ごとに違います（ルームのチャットは同じ部屋で 3 秒に 1 件、大会チャットと掲示板は 1 時間に 5 件）。共通化の候補です。`packages/contexts/community/src/domain/reports.ts:2`、`packages/contexts/community/src/use-cases/reportLimits.ts:1`。
- 大会の勝ち点と順位の関数（`tournamentRankPointsUnits`、`compareTournamentScores`、`rankTournamentStandings`）が protocol と context に重複しています。`packages/protocol/src/tournaments.ts:313`、`packages/contexts/tournament/src/domain/ranking.ts:2`。
- 大会チャットのテーブル・API・部品が `lobby_chat` の名前のままです（総合ロビーの公開チャット β は TB-247 で廃止）。`apps/worker/src/adapters/community/chatStore.ts:8`、`apps/worker/src/routes/lobbyChatRoutes.ts:52`。
- URL 検出の正規表現が `英数字.英字2字以上` を含む普通の文も拒否します。`packages/protocol/src/rooms.ts:29`。
