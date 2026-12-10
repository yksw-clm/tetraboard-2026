# データ

TetraBoard が保存するデータの一覧です。D1 の全テーブルと列、R2、Cache API、Analytics Engine、静的アセット、Durable Object の保存領域、Cookie、ブラウザの保存領域を、保存期間と退会時の扱いを含めて記録します。対象は `develop` の 691195d8 時点です。

## D1 の全体

- D1 は 1 つで、接続名は `APP_DB` です。DB 名はローカル `tetraboard-lobby-local`、開発 `tetraboard-dev-db`、本番 `tetraboard-2026-prod-db` です（[operations.md](operations.md#wranglerjsonc)）。
- スキーマの正は `apps/worker/src/db/schema/*.ts`（drizzle）です。drizzle は migration の生成と検査だけに使い、実行時のコードは drizzle-orm を import せず、すべて `env.APP_DB.prepare()` の生 SQL で読み書きします。
- migration は `apps/worker/migrations/` にあり、`0058_baseline.sql`（旧 0001〜0057 を 1 本にまとめた基準）から `0083_daily_puzzles.sql` までです。基準は空の D1 にだけ当たり、本番と開発は `d1_migrations` に基準の行を手で入れてあります。番号は 0059 から続け、消した 0001〜0057 の名前を使い回しません。
- 新しい migration は `bun run --cwd apps/worker db:generate -- <名前>` で作ります（`apps/worker/scripts/generateMigration.ts`）。`bun run --cwd apps/worker test:db` が全 migration を当てた SQLite と drizzle の定義の一致を確かめます。
- トリガーは drizzle で表さず SQL の migration にだけあります。残っているのは、better-auth の表（`user`、`account`、`session`）の退会フェンス 4 個、`board_post_numbers` の採番 1 個、OAuth 書き込み境界と退会台帳の封印（0069、0070、0082）、ヘッダー画像・サポーターバッジ・退会の決済の境界（0077、0080、0081）です。古い伏せ字・通知のトリガー（34 個ほか）は TB-155、TB-146 で消してあり、同じ働きは SQL の batch とテストが担います。
- 初期データは、お知らせ `feedback` 1 件と対応する通知 1 件、`lobby_chat_settings`（受付中）、`notification_metadata.started_at_ms`、`board_settings`（受付停止）、`oauth_write_boundary`（`preparing`）、`payment_badge_rollout` です。
- D1 は外部キーを強制します。`user` の行を消すと `ON DELETE CASCADE` の子（`account`、`session`、`login_provider_links`、`guest_sessions`、`guest_oauth_flows`、`legal_consents`、レートの 4 表、`daily_puzzle_results`）も消えます。
- 本番の表は 2026-12-10 に読み取りで確かめました。アプリの表は 110 個（このほかに `_cf_KV`、`d1_migrations`、`sqlite_sequence`）で、適用済みの最後の migration は `0082_x_login_credentials.sql` です。`0083` の `daily_puzzles`、`daily_puzzle_results` は本番にまだありません。主な件数は `user` 460、`account` 25、`session` 19、`guest_sessions` 432、`legal_consents` 456、`matches` 1482、`match_event_chunks` 2249、`account_match_history` 1914、`room_index` 1644、`privacy_room_players` 1648、`privacy_room_accounts` 1587、`tournaments` 15、`kpi_monthly` 31、`deleted_accounts` 0、決済の表はすべて 0 です。
- 型は SQLite の宣言型です。下の表では T=text、I=integer、R=real、`?` は NULL 可を表します。better-auth の表の日時（`createdAt`、`expiresAt` など）は宣言が integer でも、実際には ISO 文字列と旧形式のミリ秒が混在します。読む側は `sessionExpiryMsSql`、`accountCreatedAtMsSql` で両方を扱います。

- **根拠**: `apps/worker/wrangler.jsonc:44`、`apps/worker/drizzle.config.ts:1`、`apps/worker/scripts/generateMigration.ts:20`、`docs/development.md:54`、`docs/development.md:66`、`apps/worker/migrations/0058_baseline.sql:758`、`apps/worker/src/adapters/account/sessionExpiry.ts:1`、`apps/worker/src/db/schema/index.ts:1`
- **区分**: Tetra 共通候補（運営: migration と保存の基盤）
- **引き継ぎの注意**: 本番 D1 の `d1_migrations` は 0001〜0057 と基準の行を持ちます。新しい DB へ移すときは、全行をコピーするのか、表ごとに移すのかを決めてから作業します。日時の型の混在は移行時に正規化しないと、期限の比較を誤ります（下の「見直し候補」）。

## 認証とアカウントの表

| 表 | 列（型・意味） | 主キー・索引 | 読み書き | 保存期間・削除 |
| --- | --- | --- | --- | --- |
| `user` | `id` T; `name` T（表示名。OAuth 作成時は空文字）; `email` T（Google・Discord はプロバイダーのメール、X は `<id>@twitter.placeholder.invalid`、ゲストは `<id>@guest.invalid`）; `emailVerified` I; `image` T?（作成時に NULL へ固定）; `createdAt`、`updatedAt` I; `isAnonymous` I?（1=ゲスト）; `username` T?（@ID）; `profileCompleted` I?; `avatarKey` T?（R2 のキー）; `isTestUser` I?（KPI とフィードバックの社内扱い）; `guestNameCustomized` I?; `publicProfileId` T?（公開プロフィールの識別子）; `guestRegisteredAt` I?（ゲストから登録した時刻）; `avatarPresetId` T?; `profileMessage` T（ひとこと）; `favoriteGames` T（JSON 配列）; `oauth_write_started_at_ms` I?（OAuth 書き込み境界の証明） | PK `id`; 一意 `email`、`username`、`LOWER(username)`、`publicProfileId`; 索引 `(COALESCE(isAnonymous,0), 作成時刻)` | better-auth と `adapters/account/*`（プロフィール、ゲスト、登録）、ランキング、管理画面 | 利用中は保持。退会受付で名前を「退会したプレイヤー」にし、`username`・`avatarKey`・`image`・`publicProfileId` を NULL、`profileCompleted=0`。毎時の退会処理で行を物理削除 |
| `account` | `id` T; `accountId` T（プロバイダーの本人 ID）; `providerId` T（`google`、`discord`、`twitter`）; `userId` T→user; `accessToken` T?（暗号化）; `refreshToken`、`idToken` T?（常に NULL へ上書き）; `accessTokenExpiresAt` I?; `refreshTokenExpiresAt` I?; `scope` T?; `password` T?（未使用）; `createdAt`、`updatedAt` I; `addedLoginProvider` I（追加連携なら 1）; `oauth_write_started_at_ms` I?; `last_login_at_ms` I?（管理用の最終ログイン日時） | PK `id`; 一意 `(providerId, accountId)`、OAuth 3 種の `(userId, providerId)`、旧 Worker 用の `(userId, providerId)`（google・discord だけ）; 索引 `userId` | better-auth、`loginProviderLinks.ts`、`lastLogin.ts`、退会の再認証 | 退会処理で行を削除。解除用のトークンは `deletion_revocations` へ移す |
| `session` | `id` T; `expiresAt` I; `token` T; `createdAt`、`updatedAt` I; `ipAddress` T?; `userAgent` T?; `userId` T→user; `loginProvider` T?（このセッションを発行したログイン方法） | PK `id`; 一意 `token`; 索引 `userId` | better-auth、`auth.ts` の記録、管理者判定（Google 限定） | 期限切れは毎時削除。退会受付で全削除 |
| `verification` | `id`、`identifier`、`value` T; `expiresAt`、`createdAt`、`updatedAt` I | PK `id`; 索引 `identifier` | better-auth が内部で使う（アプリのコードは削除だけ） | 期限切れを毎時削除 |
| `rateLimit` | `id`、`key` T; `count`、`lastRequest` I | PK `id`; 一意 `key` | better-auth（`storage: "database"`）、ゲスト作成（IP の HMAC）、プロフィール更新（`profile:<id>`）、ログイン方法の追加 | 最終要求から 24 時間で毎時削除 |
| `avatar_deletions` | `key` T（削除待ちの R2 キー） | PK `key` | 画像の変更、退会 | 毎時 100 件まで、参照がなければ R2 と行を削除 |
| `login_provider_links` | ログイン方法の追加の手続き。`id`; `user_id`→user; `session_id`→session; `source_id`、`source_provider`、`source_subject`; `target_provider`; `stage`; `expires_at_ms`; `binding_hash`; `state_hash`?; `code_verifier`?; `nonce`?; `started_at_ms`? | PK `id`; 一意 `state_hash`; 索引 session、user、期限 | `adapters/account/loginProviderLinks.ts` | 期限切れを毎時削除 |
| `oauth_write_boundary` | 1 行だけの OAuth 書き込みの境界。`id`=1; `phase`（`preparing`、`open`、`draining`、`restoring` など）; `challenge`; `closed_at_ms`; `opened_at_ms`?; `database_id`?（開いた D1 の ID）; `legacy_changed_at_ms`?; `sealed_at_ms`? | PK `id` | `oauthWriteBoundary.ts`、決済の書き込み判定、`scripts/ci/oauthBoundary*.ts` | 削除しない（トリガーで更新と削除を制限） |

- `OAUTH_WRITE_DB_ID`（環境変数）と `oauth_write_boundary.database_id` が一致し、`phase='open'` のときだけ、新しい OAuth 登録・資格・決済の書き込みが通ります。D1 を別の DB へ復元・コピーすると、照合が外れて書き込みが止まります。
- 管理者は `ADMIN_ACCOUNT_IDS` に含まれ、`session.loginProvider='google'` のセッションで入った人だけです。

- **根拠**: `apps/worker/src/db/schema/auth.ts:14`、`apps/worker/src/db/schema/auth.ts:54`、`apps/worker/src/db/schema/auth.ts:90`、`apps/worker/src/db/schema/auth.ts:174`、`apps/worker/src/adapters/account/auth.ts:142`、`apps/worker/src/adapters/account/auth.ts:176`、`apps/worker/src/adapters/account/twitterOAuth.ts:27`、`apps/worker/src/adapters/account/guestAccounts.ts:15`、`apps/worker/src/adapters/account/oauthWriteBoundary.ts:9`、`apps/worker/src/adapters/account/deletionWrites.ts:12`、`apps/worker/src/scheduledMaintenance.ts:102`、`apps/worker/src/admin/auth.ts:24`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: Tetra ID へ移すときは、`account.accountId`（プロバイダーの本人 ID）で本人を対応付けます。`accessToken` は `BETTER_AUTH_SECRET` で暗号化してあり、秘密を変えると退会時のトークン解除ができなくなります。`oauth_write_boundary` は D1 の ID に結び付くので、DB を替えると新規登録が止まります。詳しい認証の流れは [account-auth.md](account-auth.md) にあります。

## ゲストと登録の引き継ぎの表

| 表 | 列（型・意味） | 主キー・索引 | 読み書き | 保存期間・削除 |
| --- | --- | --- | --- | --- |
| `guest_sessions` | `token_hash` T（ゲスト Cookie のハッシュ）; `account_id` T→user; `expires_at_ms` I（発行から 180 日）; `registered_at_ms` I?（登録者へ切り替えた時刻） | PK `token_hash`; 索引 `account_id` | `adapters/account/guest*.ts` | 期限切れを毎時削除。辞退・ログアウトで削除 |
| `guest_oauth_flows` | ゲストから登録する OAuth の手続き。`state`; `guest_id`→user; `guest_token_hash`; `provider`; `started_at_ms`; `expires_at_ms`; `target_id`?; `target_session_id`?; `is_new_target` I; `room_registration_id`? | PK `state` | `guestLinkWrites.ts`、`guestLinks.ts` | 期限切れを毎時削除 |
| `guest_account_merges` | ゲストを登録者へ統合した記録。`guest_id`; `account_id`; `merged_at_ms` | PK `guest_id`; CHECK `guest_id != account_id` | ゲスト統合、チャット・掲示板・通知・ランキングの読み替え | 削除しない |
| `guest_promotions` | 統合の一時記録。`guest_id`; `temporary_id`（一意）; `token_hash`; `session_id`; `created_at_ms` | PK `guest_id` | `guestLinkWrites.ts` | 統合の完了時に削除 |
| `guest_room_link_commits` | ルームの登録の確定記録。`registration_id`→registration_flows; `guest_id`; `target_id`; `oauth_state`; `committed_at_ms` | PK `registration_id` | `guestLinkWrites.ts`、`guestLinkFences.ts` | 親の削除で消える |
| `registration_flows` | 対局中のゲストが席を保ったまま登録する手続き。`id`; `secret_hash`; `room_id`; `instance_id`; `match_id`; `player_id`?; `old_token_hash`; `new_token_hash`; `created_at_ms`; `hold_until_ms`; `claim_until_ms`; `account_id`?; `session_id`?; `cancelled_at_ms`?; `record_accepted_at_ms`?; `seat_state`（既定 `held`）; `guest_account_id`? | PK `id`; 索引 `account_id`、`claim_until_ms` | `registrationWrites.ts`、`registrations.ts`、`matchClaimStore.ts` | 取消・完了で削除（`registrationWrites.ts:21`）。期限による一括削除はない |
| `registration_oauth_states` | 上の手続きの OAuth state。`state`; `registration_id`→registration_flows; `provider`; `expires_at_ms` | PK `state`; 索引 `registration_id` | `registrations.ts` | 期限切れを毎時削除 |
| `match_participant_accounts` | 対局の参加者 ID とアカウントの後付けの対応。`match_id`; `player_id`; `account_id`?; `room_id`; `instance_id`; `state`（`pending`、`applied`、`retired`、`rejected`）; `accepted_at_ms`; `retry_at_ms` | PK `(match_id, player_id)`; 一意 `(match_id, account_id)`; 索引 `(state, retry_at_ms)`、`account_id` | `adapters/record/matchClaim*.ts`、`flows/guestRegistration/claims.ts` | 削除しない。退会で `retired` にし `account_id` を NULL。`pending` は毎時 25 局ずつ再試行 |

- **根拠**: `apps/worker/src/db/schema/guests.ts:14`、`apps/worker/src/db/schema/registration.ts:12`、`apps/worker/src/db/schema/registration.ts:58`、`packages/contexts/account/src/use-cases/guestAccounts.ts:4`、`apps/worker/src/scheduledMaintenance.ts:109`、`apps/worker/src/adapters/record/matchClaimStore.ts:98`
- **区分**: TetraBoard 固有（ゲストの仕組みは Tetra 共通候補（認証）だが、席と棋譜の引き継ぎはゲーム固有）
- **引き継ぎの注意**: ゲストは `user` の行（`isAnonymous=1`）として存在し、棋譜・レート・大会が `user.id` を参照します。Tetra ID でゲストをどう表すかを決めずに `user` を移すと、ゲストの記録が孤立します。`registration_flows` には期限による一括削除がありません。

## 同意と退会の表

| 表 | 列（型・意味） | 主キー・索引 | 読み書き | 保存期間・削除 |
| --- | --- | --- | --- | --- |
| `legal_consents` | `account_id`→user; `version` T（同意した規約の版）; `accepted_at_ms` I | PK `account_id` | `adapters/privacy/consent.ts`、`registrations.ts` | 退会処理で削除 |
| `oauth_legal_consents` | OAuth 往復中の同意。`state`; `provider`; `version`; `created_at_ms`; `expires_at_ms` | PK `state` | `consent.ts` | 期限切れを毎時削除 |
| `deleted_accounts` | 退会の台帳。`id`（内部アカウント ID）; `requested_at_ms`; `completed_at_ms`?; `receipt_hash`（状況確認資格のハッシュ、一意）; `avatar_key`?; `provider`?; `revocation_token`?; `last_attempted_at_ms`; `revocation_claim_id`?; `revocation_claim_until_ms`? | PK `id`; 一意 `receipt_hash` | 退会全般。多くの書き込みが `NOT EXISTS (… deleted_accounts …)` で退会者を拒む | 削除しない（サービス運営中は保持） |
| `deletion_challenges` | 退会前の再認証。`id`; `account_id`; `provider`; `created_at_ms`; `expires_at_ms`; `verified_at_ms`?; `oauth_state`?; `verified_session_id`? | PK `id` | `deletionConfirmation.ts`、`deletionVerification.ts` | 期限切れを毎時削除。受付で削除 |
| `deletion_flows` | 退会画面の手続き（寿命 24 時間）。`id`; `account_id`; `expires_at_ms` | PK `id` | 同上 | 期限切れを毎時削除 |
| `deletion_provider_authorizations` | 追加したログイン方法の再認可。`id`; `challenge_id`→deletion_challenges; `flow_id`→deletion_flows; `session_id`; `credential_id`; `provider`; `subject`; `state_hash`?; `code_verifier`?; `nonce`?; `expires_at_ms` | PK `id`; 一意 `challenge_id`、`state_hash`; 索引 flow、期限 | `deletionProviderAuthorization.ts` | 期限切れを毎時削除 |
| `deletion_images` | 退会者の削除待ち画像。`account_id`→deleted_accounts; `key` | PK `(account_id, key)` | `deletionJobs.ts`、`avatarUploads.ts` | R2 削除後に削除 |
| `deletion_rooms` | 退会者を除去するルーム。`account_id`→deleted_accounts; `room_id` | PK `(account_id, room_id)`; 索引 `(room_id, account_id)` | `deletionJobs.ts`、`roomDeletionQuery.ts`、GameRoom | DO の除去後に削除 |
| `deletion_revocations` | プロバイダーのトークン解除の未完了分。`account_id`→deleted_accounts; `provider`; `token`（暗号化済み）; `require_success` I; `revocation_confirmed` I; `revocation_claim_id`?; `revocation_claim_until_ms`? | PK `(account_id, provider)` | `deletionJobs.ts`、`deletionRequest.ts` | 解除の確定で削除 |
| `deletion_revocation_attempts` | 解除要求の送信記録。`claim_id`; `account_id`; `provider` | PK `claim_id`; FK→deletion_revocations | `deletionJobs.ts` | 解除の確定で削除 |
| `deletion_provider_holds` | 解除中の資格での再登録を止める保留。`account_id`→deleted_accounts; `provider`; `subject_hash`（鍵付きハッシュ） | PK `(provider, subject_hash)`; 索引 `account_id` | `deletionProviderHolds.ts`、`providerDeletionHold.ts` | 解除の確定で削除 |
| `deletion_provider_releases` | 解除を確定した資格の照合値。`provider`; `subject_hash`; `released_at_ms` | PK `(provider, subject_hash)`; 索引 時刻 | 同上 | 10 分（認可の最大寿命）を過ぎた行を毎時削除 |
| `deletion_compatibility_attempts` | 旧経路の結果不明の送信。`claim_id` | PK `claim_id` | `deletionCompatibilityAttempts.ts` | 処理後に削除 |
| `privacy_avatar_uploads` | 保存中のアイコンのアップロード。`key`; `account_id`; `started_at_ms` | PK `key` | `avatarUploads.ts` | 完了・退会で削除 |
| `privacy_room_accounts` | アカウントが入ったルーム。`account_id`; `room_id` | PK `(account_id, room_id)` | 席予約、ゲスト統合、退会の対象探し | 退会処理で削除。それ以外は削除しない |
| `privacy_room_players` | ルームの席とアカウントの対応。`account_id`; `room_id`; `instance_id`; `player_id`; `avatar_key`? | PK 4 列; 索引 `(room_id, instance_id, player_id)` | 同上、`indexScrub.ts` | 退会で `avatar_key` を NULL。行は削除しない |

- **根拠**: `apps/worker/src/db/schema/privacy.ts:14`、`apps/worker/src/db/schema/privacy.ts:142`、`packages/contexts/privacy/src/domain/deletion.ts:4`、`apps/worker/src/flows/accountPurge/requestDeletion.ts:20`、`apps/worker/src/flows/accountPurge/processDeletions.ts:12`、`apps/worker/src/scheduledMaintenance.ts:107`、`docs/runbooks/privacy.md:15`
- **区分**: Tetra 共通候補（認証・運営: 退会）
- **引き継ぎの注意**: `deleted_accounts` は退会者の書き込みを拒む照合に使い続けます。D1 を復元するときは、この台帳を古い時点へ戻さず、`completed_at_ms` を NULL にして入れ直します（`docs/runbooks/privacy.md:9`）。退会の流れは [account-auth.md](account-auth.md) にあります。

## ルームと席の表

| 表 | 列（型・意味） | 主キー・索引 | 読み書き | 保存期間・削除 |
| --- | --- | --- | --- | --- |
| `room_index` | 公開一覧の索引。`room_id`（5 桁）; `game`; `mode`; `main_time_ms`; `byoyomi_ms`; `status`; `host_name`?; `human_count`; `cpu_count`; `capacity`; `open_seats`; `updated_at_ms`; `revision`; `closed` I（0/1）; `host_avatar_url`?; `instance_id`?（部屋の世代）; `host_player_id`?; `tournament_id` I?; `participants_json`?; `matchmaking` I; `match_kind`?（`rated`、`tournament`、`normal`、`unknown`）; `match_sequence` I?; `closed_at_ms`?; `closed_observed_at_ms`?; `room_name`? | PK `room_id`; 索引 公開順、ロビー順、閉鎖後の保持 | GameRoom の索引ジョブ（`roomIndexWrite.ts`）、一覧（`roomIndexRead.ts`）、退会 | 閉じてから 30 日（閉鎖時刻が不明なら初回確認から 30 日）で、DO が `ready` を返した行を毎時 25 件まで削除 |
| `room_index_deleted_revisions` | 削除した索引の版。`room_id`; `deleted_through_revision` | PK `room_id` | 索引の削除、書き込み、退会 | 削除しない |
| `room_index_retention_cursor` | 上の点検の位置（1 行）。`id`=1; `closed_sort_at_ms`; `room_id` | PK `id` | `roomIndexRetention.ts` | 削除しない |
| `account_room_seats` | アカウントが座っている席（1 人 1 席）。`account_id`; `operation_id`（一意）; `room_id`; `instance_id`; `player_id`; `name`; `avatar_key`?; `created_at_ms`; `checked_at_ms`; `avatar_preset_id`? | PK `account_id` | 入室、マッチング、大会、ゲスト統合 | 退室で削除。確定しない予約は 30 秒後から毎時回収 |
| `room_avatar_refs` | 席が参照するアイコン。`operation_id`; `room_id`; `instance_id`; `player_id`; `avatar_key` | PK `operation_id`; 索引 `avatar_key` | 入室、アイコン削除の判定 | 退室・退会で削除 |
| `room_match_sequences` | レート戦・大会の通し番号。`match_id`; `scope`（`rated:<game>` か `tournament:<key>`）; `sequence` | PK `match_id`; 一意 `(scope, sequence)` | `matchSequences.ts` | 削除しない |
| `matchmaking_wait_reservations` | レート戦の待機の予約。`account_id`→user; `queue_key`; `operation_id`（一意）; `lease_until_ms`; `match_operation_id`? | PK `account_id` | `adapters/matchmaking/*`、`flows/matchmakingRoom/prepare.ts` | 成立・取消・退会で削除 |

- **根拠**: `apps/worker/src/db/schema/rooms.ts:13`、`apps/worker/src/db/schema/rooms.ts:83`、`apps/worker/src/adapters/room/roomIndexRetention.ts:3`、`apps/worker/src/adapters/record/matchSequences.ts:3`、`apps/worker/src/flows/accountSeats/reserve.ts:14`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: ルームの本体は GameRoom DO にあり、`room_index` は写しです（[realtime.md](realtime.md)）。`room_id` は 5 桁で再利用されるため、`instance_id` と組で扱います。

## 棋譜とレートの表

| 表 | 列（型・意味） | 主キー・索引 | 読み書き | 保存期間・削除 |
| --- | --- | --- | --- | --- |
| `matches` | 保存した対局。`id`; `game`; `mode`; `started_at_ms`; `ended_at_ms`; `record_json`（棋譜 JSON。ゲスト名を含む） | PK `id`; 索引 `(game, started_at_ms desc, id desc)`、`(started_at_ms desc, id desc)` | `adapters/record/*`、レート、プロフィール、ロビーの最近の対局 | 期限削除なし。退会者は `record_json` の中を伏せ字にする |
| `match_event_chunks` | 棋譜のイベント列の分割保存。`match_id`; `chunk_index`; `start_index`; `event_count`; `events_json` | PK `(match_id, chunk_index)` | `matchRecordStore.ts`、`matchReadStore.ts` | 削除しない |
| `match_uploads` | 分割保存の途中の記録。`id`; `record_json`; `event_count`; `chunk_count` | PK `id` | `matchRecordStore.ts`、`publication.ts` | 公開時に削除 |
| `account_match_history` | 本人の対局履歴の索引。`account_id`; `match_id`→matches; `mode`; `started_at_ms`; `game`（既定 `four-reversi`） | PK `(account_id, match_id)`; 索引 ページ用 2 本 | 記録の保存、本人の棋譜一覧、KPI | 退会で削除 |
| `four_shogi_formation_usages` | 四人将棋の戦法の使用。`match_id`→matches; `analyzer_id`; `analysis_version`; `rules_version`; `used_by_side_json` | PK `match_id` | `formationStats.ts`、`publication.ts` | 削除しない |
| `elo_rating_changes` | 二人用（`shogi`、`reversi`）のレートの変化。`game`; `match_id`→matches; `account_id`→user; `rating_before` R; `rating_after` R; `rated_games`; `human_games` | PK `(match_id, account_id)`; 一意 `(account_id, game, rated_games)` | `adapters/rating/*`（表名は `tables.ts` で切り替え） | 退会受付で削除 |
| `elo_rating_pending` | レート保存待ち。`game`; `account_id`→user; `match_id`; `room_id`?; `instance_id`? | PK `(game, account_id)`; 索引 `match_id` | 同上 | 保存完了・退会で削除 |
| `skill_rating_changes` | 四人用（`four-shogi`、`four-reversi`）のレート。`mu_before`、`sigma_before`、`mu_after`、`sigma_after` R ほかは上と同じ | 同上 | 同上 | 退会受付で削除 |
| `skill_rating_pending` | 四人用の保存待ち | 同上 | 同上 | 同上 |

- **根拠**: `apps/worker/src/db/schema/matches.ts:4`、`apps/worker/src/db/schema/ratings.ts:13`、`apps/worker/src/db/schema/fourPlayerRatings.ts:13`、`apps/worker/src/adapters/rating/tables.ts:5`、`apps/worker/src/adapters/record/privacyScrub.ts:41`、`apps/worker/src/flows/accountPurge/requestDeletion.ts:43`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 現在のレートは変化の最新行から求め、別の「現在値」の表はありません。棋譜は退会者を伏せ字にしたまま保持する決まりです（`docs/specs/privacy.md:45`）。詳細は [play.md](play.md) と [games.md](games.md) にあります。

## バッジ・通知・お知らせの表

| 表 | 列（型・意味） | 主キー・索引 | 読み書き | 保存期間・削除 |
| --- | --- | --- | --- | --- |
| `account_badge_awards` | 獲得バッジ。`account_id`; `game`（四人 2 種）; `badge_id`; `tier` 1〜3; `value`; `previous_tier` 0〜3; `match_id`? | PK `(account_id, game, badge_id, tier)` | `badgeAwards.ts`、`badgeEvents.ts` | 退会で削除 |
| `account_badge_notifications` | 対局後のバッジ表示待ち。`account_id`; `match_id`; `game`; `created_at_ms`; `shown_at_ms`?; `claim_token`?; `claim_until_ms`? | PK `(account_id, match_id)` | `badgeNotifications.ts` | 退会で削除 |
| `notification_events` | ベルの通知。`seq` I 自動採番; `kind`（`announcement`、`tournament`、`badge`、`reply`）; `source_id`; `account_id`（全員宛ては空文字）; `created_at_ms`; `payload_json`; `legacy` I（1=既読扱い） | PK `seq`; 一意 `(kind, source_id, account_id)`; 索引 `(account_id, seq)` | `notifications.ts`、お知らせ、大会の確定、バッジ、掲示板の返信 | 期限削除なし。退会で本人宛てを削除 |
| `account_notification_reads` | 個別既読。`account_id`; `notification_seq`→notification_events | PK 2 列 | `notifications.ts` | 退会で削除 |
| `account_notification_state` | 全体既読の基準。`account_id`; `baseline_seq`; `read_all_seq` | PK `account_id` | 同上 | 退会で削除 |
| `notification_metadata` | `key`; `value` I（`started_at_ms`） | PK `key` | `badgeEvents.ts` | 削除しない |
| `announcements` | お知らせ。`id`; `title`; `body`; `kind`（`improvement`、`feature`、`tournament`、`other`）; `published` 0/1; `created_at_ms`; `updated_at_ms`; `version`; `published_on`（日付文字列） | PK `id`; 索引 公開順 2 本 | `announcements.ts`、管理画面 | 管理画面の操作だけ |
| `announcement_lobby_targets` | お知らせを出すゲーム。`announcement_id`→announcements; `game` | PK 2 列 | 同上 | 親の削除で消える |

- **根拠**: `apps/worker/src/db/schema/notifications.ts:12`、`apps/worker/src/db/schema/notifications.ts:72`、`apps/worker/src/db/schema/announcements.ts:4`、`apps/worker/src/flows/accountPurge/deletionCleanup.ts:51`
- **区分**: Tetra 共通候補（通知）
- **引き継ぎの注意**: `notification_events` は全員宛てを `account_id=''` の 1 行で表し、新しい人は `baseline_seq` より前を既読扱いにします。期限削除がなく増え続けます。詳細は [community.md](community.md) にあります。

## 公開チャットと通報の表

| 表 | 列（型・意味） | 主キー・索引 | 読み書き | 保存期間・削除 |
| --- | --- | --- | --- | --- |
| `lobby_chat_messages` | 公開チャット（大会ごと）。`id`; `account_id`; `body`; `sent_at_ms`; `request_id`; `body_hash`; `sender_public_id`?; `tournament_id` I?→tournaments.public_id | PK `id`; 一意 `(account_id, request_id)`; 索引 時刻、本人、大会と時刻 | `chatStore.ts`、`chatModeration.ts` | 7 日で毎時削除。同じ `tournament_id`（NULL 同士を含む）で新しい 500 件を超えた分は投稿時に削除。退会者の投稿も削除 |
| `lobby_chat_requests` | 再送の台帳。`account_id`; `request_id`; `message_id`; `body_hash`; `sent_at_ms`; `tournament_id`? | PK 2 列 | `chatStore.ts` | 7 日、退会で削除 |
| `lobby_chat_reports` | 公開チャットの通報の証拠。`id`; `message_id`; `sender_account_id`?; `sender_public_id`?; `sender_name`; `body`; `sent_at_ms`; `reporter_account_id`?; `reported_at_ms`; `status`（既定 `pending`）; `tournament_id`? | PK `id`; 一意 `(message_id, reporter_account_id)` | `chatReports.ts`、`chatModeration.ts` | 通報から 7 日で削除。退会者は名前を「退会したプレイヤー」にし ID を NULL |
| `lobby_chat_senders` | 投稿者の状態。`account_id`; `public_id`（一意）; `last_sent_at_ms`; `stopped` I（投稿停止） | PK `account_id` | `chatStore.ts`、`chatModeration.ts` | 退会で削除 |
| `lobby_chat_settings` | 全体の受付（1 行）。`id`=1; `accepting` | PK `id` | 同上 | 削除しない |
| `reports` | ルーム内チャットの通報。`id`; `room_id`; `instance_id`; `message_id`; `sender_id`; `sender_name`; `body`; `sent_at_ms`; `reporter_hash`; `reported_at_ms`; `expires_at_ms`（通報から 7 日）; `status`（`open`、`resolved`）; `action`? | PK `id`; 一意 `(instance_id, message_id, reporter_hash)`; 索引 3 本 | `adapters/community/reports.ts`、`MODERATOR_TOKEN` の運営者 API | 期限切れを毎時削除 |

- **根拠**: `apps/worker/src/db/schema/chat.ts:13`、`apps/worker/src/db/schema/chat.ts:106`、`packages/contexts/community/src/domain/chat.ts:3`、`packages/contexts/community/src/domain/reports.ts:1`、`apps/worker/src/adapters/community/chatCleanup.ts:3`、`apps/worker/src/adapters/community/chatStore.ts:144`
- **区分**: Tetra 共通候補（運営: モデレーション）
- **引き継ぎの注意**: 表名は `lobby_chat_*` ですが、現在は大会ごとのチャットです（旧総合ロビーの発言は `tournament_id` が NULL）。詳細は [community.md](community.md) にあります。

## 掲示板の表

| 表 | 列（型・意味） | 主キー・索引 | 読み書き | 保存期間・削除 |
| --- | --- | --- | --- | --- |
| `board_posts` | 投稿と返信。`id`; `game_id`（6 ゲーム）; `parent_id`?→board_posts（返信の元）; `account_id`?; `body`?（削除で NULL）; `posted_at_ms`; `deleted_at_ms`?; `deletion_reason`?（`author`、`moderator`、`withdrawn`）; `match_id`?; `position` I?（添付の局面番号）; `request_id`?; `body_hash`? | PK `id`; 一意 `(account_id, request_id)`; 索引 タイムライン（元投稿だけ）、返信、本人 | `adapters/community/board*.ts` | 期限削除なし。削除は論理削除で本文と添付を NULL。退会で `withdrawn` にし `account_id` を NULL |
| `board_post_numbers` | 公開の通し番号。`number` I 自動採番; `post_id`→board_posts（一意） | PK `number` | `boardReads.ts`、トリガー `board_post_numbers_assign` | 投稿と同時に消える（物理削除はない） |
| `board_likes` | いいね。`post_id`→board_posts; `account_id`; `liked_at_ms` | PK 2 列; 索引 `account_id` | `boardActions.ts` | 取り消し・退会で削除 |
| `board_senders` | 投稿間隔と投稿停止。`account_id`; `last_posted_at_ms`; `stopped` | PK `account_id` | `boardPosting.ts`、`boardModeration.ts` | 退会で削除 |
| `board_settings` | 受付（1 行）。`id`=1; `accepting`（初期値 0） | PK `id` | 同上 | 削除しない |
| `board_reports` | 通報の証拠（投稿の削除と独立）。`id`; `post_id`; `game_id`; `parent_id`?; `author_account_id`?; `author_name`; `body`; `posted_at_ms`; `reason`; `reporter_account_id`?; `reported_at_ms`; `status`; `moderator_deleted_at_ms`? | PK `id`; 索引 4 本 | `boardReports.ts`、`boardModeration.ts` | 通報から 7 日で毎時削除。退会者の名前と ID を除去 |

- **根拠**: `apps/worker/src/db/schema/board.ts:15`、`apps/worker/src/db/schema/board.ts:108`、`apps/worker/migrations/0062_board_post_numbers.sql:1`、`apps/worker/src/adapters/community/boardDeletion.ts:8`、`apps/worker/src/adapters/community/boardCleanup.ts:3`
- **区分**: TetraBoard 固有（通報と投稿停止は Tetra 共通候補（運営））
- **引き継ぎの注意**: 返信の数といいねの数は集計列を持たず、読むときに数えます。詳細は [community.md](community.md) にあります。

## フィードバックの表

| 表 | 列（型・意味） | 主キー・索引 | 読み書き | 保存期間・削除 |
| --- | --- | --- | --- | --- |
| `feedback` | `id`; `submission_id`（一意）; `payload_hash`; `author`（`account` か `guest`）; `reporter_hash`（`FEEDBACK_HASH_SECRET` の HMAC）; `internal` I（管理者・テスト利用者）; `kind`; `game`; `body`; `expectation`; `steps`; `technical`?（ブラウザの UA、画面寸法、ビルド、部屋の JSON）; `received_at_ms`; `expires_at_ms`（受付から 180 日）; `first_reviewed_at_ms`?; `status`; `priority`; `topic_id`?→feedback_topics; `note`; `issue_url`; `version`; `attachment_key`?（R2 `feedback/<id>.webp`）; `ready` I; `deleted` I; `account_id`?; `rating` I? 1〜5; `opponent`?（`cpu`、`human`） | PK `id`; 索引 新着、期限、本人 | `feedbackSubmission.ts`、`feedbackAdmin.ts` | 期限切れ・`deleted=1`・1 日以上 `ready=0` の行を毎時 100 件まで、R2 の添付とともに削除。退会で本人分を削除 |
| `feedback_history` | 管理画面の変更履歴。`id`; `feedback_id`→feedback; `admin_id`; `admin_name`; `at_ms`; `changes` | PK `id`; 索引 `(feedback_id, at_ms)` | `feedbackAdmin.ts` | 親とともに削除。退会した管理者の行も削除 |
| `feedback_limits` | 送信の回数制限。`key`; `window_ms`; `count`; `expires_at_ms` | PK 2 列; 索引 期限 | `feedbackSubmission.ts` | 期限切れを毎時削除 |
| `feedback_topics` | 管理用の分類。`id`; `name`（一意）; `version` | PK `id` | `feedbackAdmin.ts` | 管理画面の操作だけ |
| `feedback_uploads` | 添付のアップロード台帳。`key`; `created_at_ms` | PK `key` | `feedbackSubmission.ts` | 1 日を過ぎた孤立分を R2 とともに削除 |

- **根拠**: `apps/worker/src/db/schema/feedback.ts:12`、`packages/contexts/community/src/domain/feedback.ts:3`、`packages/contexts/community/src/use-cases/cleanupFeedback.ts:13`、`apps/worker/src/adapters/community/feedbackSubmission.ts:24`、`apps/worker/src/flows/accountPurge/deletionCleanup.ts:27`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: 本人の照合は `reporter_hash` と `account_id` の両方で行います。`FEEDBACK_HASH_SECRET` を変えると、退会時に過去のフィードバックを見つけられなくなります。

## 大会の表

| 表 | 列（型・意味） | 主キー・索引 | 読み書き | 保存期間・削除 |
| --- | --- | --- | --- | --- |
| `tournaments` | `key`（UUID、DO 名）; `public_id` I?（公開番号、一意）; `name`; `description`; `rules_description`; `starts_at_ms`?; `ends_at_ms`?; `published` 0/1; `version`; `rule_version` 1/2; `finalized_at_ms`?; `created_at_ms`; `updated_at_ms`; `chat_accepting` 0/1; `game`（`four-shogi`、`four-reversi`、`four-gomoku`）; `settings_json`?（規則版 2 で必須） | PK `key`; 索引 2 本; CHECK 5 本 | `adapters/tournament/*`、管理画面 | 削除しない |
| `tournament_entries` | エントリー。`id`; `tournament_key`→tournaments; `account_id`?; `entered_at_ms`; `deleted` I | PK `id`; 一意 `(tournament_key, account_id)`; 索引 一覧、有効な本人 | `entries.ts`、`queue.ts` | 退会で `deleted=1`、`account_id` を NULL |
| `tournament_matches` | 大会の対局。`id`; `tournament_key`; `room_id`; `instance_id`; `phase`（`reserved`、`playing`、`saving`、`saved`、`aborted`）; `started_at_ms`?; `finished_at_ms`?; `updated_at_ms` | PK `id`; 索引 `(tournament_key, phase)` | `groupWrites.ts`、`publication.ts`、`flows/tournamentRoom/*` | 削除しない |
| `tournament_match_players` | 対局の参加者。`match_id`→tournament_matches; `entry_id`→tournament_entries; `account_id`?; `player_id`; `operation_id` | PK 2 列; 一意 `(match_id, player_id)` | 同上 | 退会で `account_id` を NULL |
| `tournament_point_events` | 対局ごとの順位と得点。`match_id`; `entry_id`; `rank` 1〜4; `knockouts` 0〜3; `points_units` | PK 2 列; 索引 `entry_id` | `publication.ts` | 削除しない |
| `tournament_scores` | 順位表。`entry_id`; `tournament_key`; `points_units`; `games`; `first`〜`fourth`; `knockouts`; `rank_sum`; `final_rank`? | PK `entry_id`; 索引 順位 | `finalization.ts`、`publication.ts` | 削除しない |
| `tournament_wait_reservations` | 大会の待機の予約。`account_id`; `tournament_key`; `operation_id`（一意）; `lease_until_ms`; `match_operation_id`? | PK `account_id` | `queue.ts`、`recovery.ts` | 成立・取消・退会で削除 |

- **根拠**: `apps/worker/src/db/schema/tournaments.ts:12`、`apps/worker/src/flows/accountPurge/deletionCleanup.ts:6`、`apps/worker/src/adapters/tournament/recovery.ts:13`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 大会の進行中の状態は TournamentCoordinator DO にもあります（[realtime.md](realtime.md)）。詳細は [play.md](play.md) にあります。

## デイリーパズルと KPI の表

| 表 | 列（型・意味） | 主キー・索引 | 読み書き | 保存期間・削除 |
| --- | --- | --- | --- | --- |
| `daily_puzzles` | 日替わりの問題。`number` I（回数）; `date` T; `game`; `puzzle_json`; `puzzle_key`（重複出題を避ける鍵）; `created_at_ms` | PK `(number, game)`; 一意 `(date, game)`; 索引 `date` | `adapters/dailyPuzzle/dailyPuzzles.ts`、`scripts/stockDailyPuzzles.ts`（D1 へ手で補充） | 削除しない |
| `daily_puzzle_results` | 本人の結果。`account_id`→user; `number`; `game`; `result`（`cleared`、`gave_up`）; `finished_at_ms`; `on_day` I | PK 3 列 | 同上 | 退会で削除 |
| `kpi_monthly` | 月次 KPI。`month`; `metric`; `value` R; `computed_at_ms` | PK 2 列 | `kpi/monthly.ts`（前月分がなければ毎時に保存） | 削除しない |

- **根拠**: `apps/worker/src/db/schema/dailyPuzzles.ts:11`、`apps/worker/migrations/0083_daily_puzzles.sql:1`、`apps/worker/scripts/stockDailyPuzzles.ts:59`、`apps/worker/src/kpi/monthly.ts:29`
- **区分**: デイリーパズルは TetraBoard 固有。KPI は Tetra 共通候補（計測）
- **引き継ぎの注意**: `daily_puzzles` は本番に未適用です（2026-12-10 時点）。`puzzle_key` はアプリの実行時には読まず、補充スクリプトだけが使います。詳細は [premium-puzzle-settings.md](premium-puzzle-settings.md) と [admin-analytics.md](admin-analytics.md) にあります。

## Premium（決済・金色の枠・バッジ・ヘッダー画像）の表

2026-12-09 から Premium は凍結中で（ADR 0025）、本番の決済の表はすべて空です。

| 表 | 意味 | 主キー・主な索引 | 保存期間・削除 |
| --- | --- | --- | --- |
| `supporter_avatar_frames` | 金色の枠の表示設定。`account_id`; `enabled` 0/1; `updated_at_ms` | PK `account_id` | 退会で削除 |
| `payment_accounts` | アカウントと Stripe の対応。`account_id`; `correlator`（一意、HMAC）; `stripe_customer_id`?（一意）; `created_at_ms` | PK `account_id` | 削除しない |
| `payment_subscriptions` | 契約の写しと照合の状態。`subscription_id`; `account_id`?; `stripe_customer_id`?; `match_state`?; `status`?; `cancel_at_period_end`; `current_period_end_ms`?; `ended_at_ms`?; `paid_through_ms`?; `first_paid_at_ms`?; `member_until_ms`?; 照合用の世代・lease・再試行の列; `reconciled_price_id`?; `checkout_consent`?; `management_conflict_at_ms`?; `checkout_retry` | PK `subscription_id`; 索引 本人、再試行、資格の終わり、古い照合 | 削除しない |
| `payment_webhook_events` | Webhook の受信台帳。`event_id`; `event_type`; `subscription_id`?; `received_at_ms`; `processed_at_ms`?; `checkout_session_id`? | PK `event_id` | 一部をバッジの証跡処理で削除 |
| `payment_reconciliation_runs` | 全件照合の進行。`name`; `phase`; `cursor`?; 時刻 3 列 | PK `name` | 削除しない |
| `payment_stripe_accounts` | 接続を許す Stripe アカウント（1 行）。`id`=1; `account_id`; `livemode`; `recorded_at_ms` | PK `id` | 削除しない |
| `payment_checkout_attempts` | 申込の受付と同意の証跡。`id`; `account_id`; `correlator`; `confirmation_hash`（一意）; `offer_version`; `transfer_version`?; `accepted_at_ms`; `origin`; `stripe_account_id`; `livemode`; `price_id`; `customer_id`?; `params_json`; 期限と送信の列; `holds_slot`; `state`; 走査・lease の列 | PK `id`; 一意 本人の枠 | 削除しない |
| `payment_checkout_confirmations` | 申込の確認トークン。`token_hash`; `account_id`; `session_id`; `offer_version`; `attempt_id`?; `expires_at_ms` | PK `token_hash` | 期限切れを毎時削除 |
| `payment_checkout_sessions` | Checkout Session の写し。`session_id`; `attempt_id`?; `account_id`?; `correlator`?; `stripe_account_id`; `livemode`; `customer_id`?; `subscription_id`?; `price_id`?; `status`?; `terms_consent`?; `expires_at_ms`?; `verified`; 世代・再試行の列; `issue`?; `owner_scan_after`?; `observation_revision`; `consent_offer_version`? | PK `session_id` | 削除しない |
| `payment_cancellation_requests` | 解約の受付。`id`; `account_id`; `correlator`; Stripe の 4 列; `origin`; `accepted_at_ms`; 送信・反映・確定の時刻; `status`; 更新請求の走査の列; lease の列 | PK `id`; 一意 契約 | 削除しない |
| `payment_cancellation_renewals` | 解約と重なった更新請求。`request_id`; `invoice_id`; `finalized_at_ms`?; `paid_at_ms`?; `recorded_at_ms` | PK 2 列 | 削除しない |
| `payment_operation_dispatches` | Stripe への送信の冪等台帳。`id`; `kind`; `operation_id`; `allowed_at_ms`; `completed_at_ms`?; `result`?; `external_id`? | PK `id` | 削除しない |
| `payment_checkout_recovery` | Checkout の復旧・失効の走査（1 行）。`id`; Stripe の 2 列; `upper_bound`; `lower_bound`; `cursor`?; `expire_open`; `phase`; `purpose`; `completed_at_ms`? | PK `id` | 削除しない |
| `payment_badge_rollout` | バッジ導入の時刻（1 行）。`id`; `installed_at_ms` | PK `id` | 削除しない |
| `payment_badge_history` | バッジの継続期間の基礎。Stripe の 3 列; `account_id`; `stripe_customer_id`; `price_id`; `database_id`; `database_opened_at_ms`; `generation`; `interval_id`?; `start_ms`?; `until_ms`?; `denied_at_ms`?; `grace_json` | PK `(stripe_account_id, livemode, subscription_id)` | 退会で削除 |
| `payment_badge_periods` | 支払い済み期間。Stripe の 3 列; `generation`; `scan_id`; `correlator`; `start_ms`; `end_ms`; `initial` | PK 7 列 | 退会・証跡の更新で削除 |
| `supporter_badge_visibility` | バッジの公開の選択。Stripe の 2 列; `account_id`; `interval_id`?; `revision`; `consent_version`?; `selected_at_ms`?; `database_id`; `database_opened_at_ms` | PK 3 列 | 退会で削除 |
| `payment_purchase_review_evidence` | 重複申込などの調査の証跡。`generation` I 自動採番; Stripe の 2 列; `account_id`; `kind`; `reference`; `counterpart`; `observed_at_ms` | PK `generation`; 一意 事実 | 削除しない |
| `payment_purchase_review_resolutions` | 調査の解決。Stripe の 2 列; `account_id`; `generation`; `resolved_by`; `resolved_at_ms` | PK 4 列 | 削除しない |
| `payment_withdrawal_invoices` | 退会後に確定した請求。Stripe の 2 列; `invoice_id`; `account_id`; `withdrawal_requested_at_ms`; `subscription_id`; `customer_id`; `price_id`; `paid_at_ms`; `amount_paid`; `observed_at_ms` | PK 5 列 | 削除しない |
| `payment_invoice_observations` | 支払い済み請求の観測。`subscription_id`; `generation`; Stripe の 2 列; `invoice_id`; `customer_id`; `correlator`; `price_id`; `paid_at_ms`; `amount_paid`; 期間 2 列; `billing_reason`?; `finalized_at_ms`? | PK 5 列 | 証跡の更新で削除 |
| `payment_deletion_handoff` | 退会の課金停止・返金の引き継ぎ。`account_id`; `requested_at_ms`; `updated_at_ms`; 世代・再試行・lease の列 | PK `account_id` | 削除しない |
| `payment_withdrawal_work` | 退会の課金停止・返金の作業。`account_id`; `requested_at_ms`; Stripe の 2 列; `kind`; `target_id`; `parent_id`?; `scheduled_gen`; `pending`; `issue`?; `cursor`?; `evidence`?; `next_attempt_at_ms`; `charge_id`? | PK 6 列 | 削除しない |
| `payment_withdrawal_refunds` | 返金。`id`; `account_id`; `requested_at_ms`; Stripe の 2 列; `payment_id`; `charge_id`; `amount`; `currency`; `allowed_at_ms`; `refund_id`?; `status` | PK `id`; 一意 処理中の返金 | 削除しない |
| `payment_withdrawal_reviews` | 返金の運営の判断。`account_id`; `requested_at_ms`; Stripe の 2 列; `payment_id`; `charge_id`; `paid_at_ms`; `amount`; `currency`; `generation`; `decision`; `evidence_ref`; `reviewer_id`; `reviewed_at_ms`; `capture_not_before_ms`? | PK 6 列 | 削除しない |
| `payment_withdrawal_item_deletions` | 削除された請求項目の観測。Stripe の 2 列; `invoice_item_id`; `customer_id`; `invoice_id`?; `event_id`; `observed_at_ms` | PK 4 列 | 削除しない |
| `profile_headers` | 公開中のヘッダー画像。`account_id`; `version` | PK `account_id` | 退会で削除 |
| `profile_header_operations` | ヘッダー画像の保存操作。`account_id`; `operation_id`; `viewer_ref`; `version`（一意）; `expected_version`?; `content_hash`?; `object_key`?（R2、一意）; `public_generation`?; `state`（`pending`、`current`、`retired`）; `created_at_ms`; `expires_at_ms`; `writes_in_flight`; `write_lease_until_ms` | PK 2 列; 索引 掃除用 | 期限切れの `pending` を `retired` にし、毎時 50 件まで R2 とともに削除 |
| `profile_header_sweep` | R2 の孤立画像の走査位置（1 行）。`id`; `after_key`? | PK `id` | 削除しない |

- **根拠**: `apps/worker/src/db/schema/payments.ts:12`、`apps/worker/src/db/schema/supporterBadges.ts:4`、`apps/worker/src/db/schema/paymentInvestigations.ts:10`、`apps/worker/src/db/schema/paymentWithdrawals.ts:11`、`apps/worker/src/db/schema/profileHeaders.ts:10`、`apps/worker/src/adapters/payments/profileHeaderCleanup.ts:61`、`apps/worker/src/adapters/payments/supporterBadges.ts:166`、`docs/runbooks/privacy.md:21`
- **区分**: Tetra 共通候補（課金）。金色の枠・バッジ・ヘッダー画像の表示は TetraBoard 固有
- **引き継ぎの注意**: Stripe の識別子は環境（`stripe_account_id`、`livemode`）と組で保存します。退会後も `payment_*` の表は `account_id` を保持し、決済の証跡として残ります（[premium-puzzle-settings.md](premium-puzzle-settings.md)）。

## 使われていない表と列

アプリのコード（`apps/worker/src`、`packages`）とスクリプトを grep して確かめました。全 112 表はいずれかのコードが読み書きしています。使われていない、または書き込みが止まっている列は次のとおりです。

- `user.image`: 作成時に NULL へ固定し、退会でも NULL にします。読み出しはしますが値が入りません。
- `user.isTestUser`: 読むだけで、アプリに書き込む経路がありません（旧アカウント移行のスクリプトが 0 を入れるだけ）。値は手作業で入れる前提です。
- `account.password`、`account.refreshTokenExpiresAt`: アプリのコードは参照しません。`password` は better-auth の既定の列です。
- `account.refreshToken`、`account.idToken`: 作成・更新のたびに NULL へ上書きします。
- `oauth_write_boundary.legacy_changed_at_ms`: migration 0069 のトリガーが書くだけで、アプリは読みません。
- `daily_puzzles.puzzle_key`: 補充スクリプトだけが使い、Worker は読みません。
- `account_user_login_provider_legacy_idx`: 旧 Worker のための索引で、コードの説明どおり切り替え期間の互換用です。

- **根拠**: `apps/worker/src/adapters/account/auth.ts:182`、`apps/worker/src/adapters/account/auth.ts:194`、`apps/worker/src/usageEvents/registration.ts:51`、`apps/worker/scripts/legacyAccountPlan.ts:113`、`apps/worker/migrations/0069_oauth_write_boundary.sql:72`、`apps/worker/scripts/stockDailyPuzzles.ts:59`、`apps/worker/src/db/schema/auth.ts:84`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 上の列は作り直しで持ち込まなくてよい候補です。`isTestUser` は KPI の除外に使うので、代わりの印が要ります。

## 個人情報にあたる列と退会での消し方

退会は 2 段階です。受付（`requestDeletion`）で利用を止めて公開から外し、毎時の退会処理（`processDeletions`）で DO・R2・外部の解除・D1 の物理削除を進めます。

| データ | 列 | 受付時 | 毎時の退会処理 |
| --- | --- | --- | --- |
| メール | `user.email` | そのまま | `user` の行を削除 |
| 表示名・@ID・画像・公開 ID | `user.name`、`username`、`avatarKey`、`image`、`publicProfileId` | 名前を「退会したプレイヤー」、ほかを NULL | `user` の行を削除。R2 のアイコンを削除 |
| ひとこと・お気に入り | `user.profileMessage`、`favoriteGames` | そのまま（公開から外れる） | `user` の行を削除 |
| プロバイダーの本人 ID・トークン | `account.accountId`、`accessToken` | トークンを `deletion_revocations` へ移す | 解除の後、`account` を削除 |
| IP と端末 | `session.ipAddress`、`userAgent` | セッションを全削除 | 同上 |
| 最終ログイン日時 | `account.last_login_at_ms` | そのまま（参照は止める） | `account` を削除 |
| 同意 | `legal_consents` | そのまま | 削除 |
| 棋譜内の名前・画像・アカウント参照 | `matches.record_json`、`match_uploads.record_json`、`room_index.host_name` ほか | 伏せ字 | DO 内の写しも伏せ字 |
| 本人の履歴・レート・バッジ・通知 | `account_match_history`、レート 4 表、`account_badge_*`、`notification_events` ほか | 履歴とレートを削除 | 残りを削除 |
| 公開チャット | `lobby_chat_messages.body` ほか | — | 削除 |
| 掲示板 | `board_posts.body` | 本文と添付を NULL（`withdrawn`） | `account_id` を NULL、いいねを削除 |
| 通報の証拠 | `reports.sender_name`、`lobby_chat_reports`、`board_reports` の名前と本文 | 一般画面へ出さない | 名前を置き換え、7 日の期限で削除 |
| フィードバック | `feedback.body`、`technical`、添付 | 非表示（`deleted=1`） | 行と R2 の添付を削除 |
| 金色の枠・バッジ・ヘッダー画像 | `supporter_avatar_frames`、`supporter_badge_visibility`、`payment_badge_*`、`profile_headers` | 公開を止める | 削除。R2 の画像を削除 |
| 決済の証跡 | `payment_*` の `account_id`、`stripe_customer_id`、金額 | 課金停止と返金の手続きへ渡す | 削除しない |

- 残すもの: `deleted_accounts`（内部 ID、受付・完了時刻、状況確認資格のハッシュ）、`privacy_room_accounts`・`privacy_room_players`（アイコン参照は NULL）、`match_participant_accounts`（`retired`）、決済の表です。
- 公開棋譜のゲスト名は個人情報を含み得ますが、期限なしで保持する決まりです（`docs/specs/privacy.md:10`）。
- `rateLimit.key` は better-auth が IP を含む鍵を作ると考えられます（未確認）。24 時間で消えます。

- **根拠**: `apps/worker/src/flows/accountPurge/requestDeletion.ts:20`、`apps/worker/src/flows/accountPurge/deletionCascade.ts:19`、`apps/worker/src/flows/accountPurge/deletionCleanup.ts:44`、`apps/worker/src/flows/accountPurge/processDeletions.ts:12`、`apps/worker/src/adapters/account/deletionWrites.ts:3`、`apps/worker/src/adapters/community/boardDeletion.ts:8`、`docs/specs/privacy.md:44`、`docs/runbooks/privacy.md:21`
- **区分**: Tetra 共通候補（認証・運営: 退会）
- **引き継ぎの注意**: 退会の削除は、D1 の表を足すたびに `deletionCleanup.ts` と `deletionCascade.ts` へ足す必要があります。漏れを防ぐ仕組みは個別のテストだけです。決済の証跡の保存期限（契約終了から 5 年など）は削除の処理がまだありません（下の「未決」）。

## R2（オブジェクトストレージ）

- バケットは 1 つで、接続名は `OBJECT_STORAGE` です。ローカル `tetraboard-2026-objects-local`、開発 `tetraboard-dev-objects`、本番 `tetraboard-2026-objects-prod` です。

| キー | 中身 | 書く | 読む | 削除 |
| --- | --- | --- | --- | --- |
| `avatars/<UUID>.webp` | 本人のアイコン（WebP） | `routes/accountProfileAvatar.ts` | `GET /api/avatars/<UUID>`（退会者の画像は 404、`Cache-Control: public, max-age=3600`） | 差し替え後に `avatar_deletions` から毎時 100 件まで。退会で削除 |
| `feedback/<id>.webp` | フィードバックの添付画像 | `feedbackSubmission.ts` | 管理画面だけ（`feedbackAdminRoutes.ts`） | フィードバックの削除と同時。孤立分は 1 日後 |
| `profile-headers/<UUID>.webp` | サポーターのヘッダー画像 | `adapters/payments/profileHeaders.ts` | 公開プロフィール（`profileHeaderRoutes.ts`） | 置き換え・退会で削除。孤立分は毎時の走査で削除 |

- プリセットのアイコンは R2 ではなく静的アセット `/assets/avatar-presets/v1/` から返します。

- **根拠**: `apps/worker/wrangler.jsonc:20`、`apps/worker/src/routes/accountProfileAvatar.ts:45`、`apps/worker/src/routes/accountAvatars.ts:5`、`apps/worker/src/routes/accountAvatars.ts:42`、`apps/worker/src/adapters/community/feedbackSubmission.ts:24`、`apps/worker/src/adapters/payments/profileHeaders.ts:15`、`apps/worker/src/adapters/payments/profileHeaderCleanup.ts:79`
- **区分**: Tetra 共通候補（UI: アイコン画像）。ヘッダー画像は TetraBoard 固有
- **引き継ぎの注意**: アイコンの URL は `/api/avatars/<UUID>` で、棋譜や索引に URL が保存されています。キーの形を変えると過去の表示が壊れます。

## KV、Cache API、Analytics Engine

- Workers KV は使っていません。`wrangler.jsonc` に KV の binding はありません。本番 D1 にある `_cf_KV` は Cloudflare の内部の表で、アプリは使いません。
- Cache API は 1 か所だけです。今日のパズルの共有画像（PNG）を `caches.default` に、URL から検索文字列を外し `v=3` を付けた鍵で保存します。応答は `Cache-Control: public, max-age=86400`。キャッシュに失敗しても画像は返し、生成に失敗したら `/assets/ogp/shogi.png` へ 302 します。
- Workers Analytics Engine に利用計測を書きます（binding `USAGE_EVENTS`、データセットはローカル `tetraboard_usage_events_local`、開発 `tetraboard_usage_events_dev`、本番 `tetraboard_usage_events`）。読み出しは binding `ANALYTICS_SQL` の SQL で行います。保持は 3 か月で、退会者の記録を個別には消せません。項目は [admin-analytics.md](admin-analytics.md) にあります。

- **根拠**: `apps/worker/wrangler.jsonc:16`、`apps/worker/src/dailyPuzzleOgp/serve.ts:31`、`apps/worker/src/dailyPuzzleOgp/serve.ts:62`、`apps/worker/src/kpi/query.ts:15`、`docs/specs/analytics.md:19`、`docs/specs/analytics.md:159`
- **区分**: Analytics Engine は Tetra 共通候補（計測）。Cache API はデイリーパズルの TetraBoard 固有
- **引き継ぎの注意**: Analytics Engine の 3 か月の保持は Cloudflare の既定に頼っており、アプリは消しません。

## 静的アセット（ASSETS）

- 開発と本番だけに `assets` の binding `ASSETS` があり、中身は `apps/worker/dist/assets` です。`scripts/buildAssets.ts` が `apps/web/dist` を丸ごと、`apps/admin/dist` を `admin/` へコピーして作ります。
- `run_worker_first: true`、`not_found_handling: none`、`html_handling: none` です。Worker が `/api` 以外を `servePublicAssets` で振り分け、HTML の差し込み（ログイン方法、OGP、noindex）や 404 を自分で返します。`/admin` は管理者の確認後だけ返し、`no-store` と `noindex` を付けます。
- ローカル（トップレベルの設定）には `ASSETS` がなく、画面は Vite が配信します。
- 画面の振り分けは [screens.md](screens.md)、HTML の情報は [seo-brand-legal.md](seo-brand-legal.md) にあります。

- **根拠**: `apps/worker/wrangler.jsonc:111`、`scripts/buildAssets.ts:1`、`apps/worker/src/worker.ts:116`、`apps/worker/src/worker.ts:122`、`apps/worker/src/publicAssets.ts:193`
- **区分**: Tetra 共通候補（UI: 配信の基盤）
- **引き継ぎの注意**: 管理画面のアセットは公開アセットと同じ binding に入っており、Worker の判定だけで守っています。

## Durable Object の保存領域

- 4 クラスとも SQLite の保存領域（`exports` の `storage: "sqlite"`）で、コードは `ctx.storage.kv` と Alarm だけを使い、SQL は使いません。
  - `GameRoom`（`GAME_ROOM`）: ルーム番号ごと。部屋、席と資格、チャット 100 件、直前局、保存待ち、CPU の予約など。
  - `TournamentCoordinator`（`TOURNAMENT_COORDINATOR`）: 大会 UUID ごと。待機・入室・配信の世代。
  - `MatchmakingCoordinator`（`MATCHMAKING_COORDINATOR`）: 待機列キーごと。FIFO、lease、割当。
  - `CpuCapacity`（`CPU_CAPACITY`）: CPU 対局の枠。
- 退会では、GameRoom の `purgeAccount` が資格を消し、保存した値から名前と画像を伏せ字にします。
- 保存のキーと寿命は [realtime.md](realtime.md) にあります。

- **根拠**: `apps/worker/wrangler.jsonc:30`、`apps/worker/wrangler.jsonc:52`、`apps/worker/src/worker.ts:48`、`apps/worker/src/flows/accountPurge/purge.ts:19`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: DO の保存形式を変えるときは、旧コードとの互換を確かめます（`docs/runbooks/deploy.md:95`）。

## Cookie

| 名前 | 中身 | 期限 | 根拠 |
| --- | --- | --- | --- |
| `tetraboard-2026.session_token`（HTTPS では `__Secure-` 付き） | better-auth の登録セッション | better-auth の既定 | `apps/worker/src/adapters/account/auth.ts:155` |
| `tetraboard-2026.state`（`__Secure-` 付きあり） | better-auth の OAuth state | better-auth の既定（未確認） | `apps/worker/src/adapters/account/auth.ts:155` |
| `tetraboard-2026.guest` | ゲストの資格（HttpOnly） | 180 日 | `apps/worker/src/routes/guestSession.ts:23` |
| `tetraboard-2026.analytics` | 計測のブラウザ ID（UUID v4、HttpOnly なし） | 365 日 | `apps/worker/src/usageEvents/visit.ts:99` |
| `tetraboard-2026.feedback` | フィードバックのブラウザ識別（HttpOnly） | 180 日 | `apps/worker/src/routes/feedbackRoutes.ts:113` |
| `tetraboard-2026.deletion-flow`、`tetraboard-2026.deletion-challenge` | 退会の手続き | 手続きの期限 | `apps/worker/src/adapters/privacy/deletionCookies.ts:1` |
| `tetraboard-2026.provider-link.<id>`（HTTPS では `__Host-` 付き） | ログイン方法の追加の結び付け | 手続きの期限 | `apps/worker/src/routes/loginProviderRoutes.ts:78` |

- **根拠**: 上の表の各行
- **区分**: Tetra 共通候補（認証・計測）
- **引き継ぎの注意**: 接頭辞 `tetraboard-2026` は better-auth の `cookiePrefix` です。名前を変えると全員がログアウトします。詳細は [account-auth.md](account-auth.md) にあります。

## ブラウザの保存領域

IndexedDB は使っていません。キーはすべて `tetraboard:` で始まります。

| 保存先 | キー | 中身 | 根拠 |
| --- | --- | --- | --- |
| localStorage | `tetraboard:settings:v1` | ブラウザ設定（音、表示など） | `apps/web/src/shared/browserSettings.ts:1` |
| localStorage | `tetraboard:appearance:v1:<profileId>` | 盤と駒の見た目の設定 | `apps/web/src/shared/boardAppearanceSettings.ts:4` |
| localStorage | `tetraboard:last-lobby-game` | 最後に開いたゲームのロビー | `apps/web/src/shared/lastLobbyGame.ts:10` |
| localStorage | `tetraboard:guest-name` | ゲスト名 | `apps/web/src/shared/guestName.ts:3` |
| localStorage | `tetraboard:notification-reads` | 未ログインの通知の既読 | `apps/web/src/features/notifications/anonymousReads.ts:2` |
| localStorage | `tetraboard:lobby-chat:hidden` | 非表示にした公開チャット | `apps/web/src/features/lobby/LobbyChat.tsx:12` |
| localStorage | `tetraboard:board-launch:seen` | 掲示板の公開案内を見た印 | `apps/web/src/features/lobby/BoardLaunchAnnouncement.tsx:7` |
| localStorage | `tetraboard:post-game-feedback-shown` | 対局後のフィードバック案内を出した印 | `apps/web/src/features/feedback/usePostGameFeedback.ts:4` |
| localStorage | `tetraboard:daily-puzzle:v1` | デイリーパズルの進み具合 | `apps/web/src/features/dailyPuzzle/dailyPuzzleRecord.ts:13` |
| localStorage | `tetraboard:profile-header:<profileId>` | ヘッダー画像の表示の印 | `apps/web/src/features/profileHeader/profileHeaderCache.ts:64` |
| localStorage | `tetraboard:admin-theme:v1` | 管理画面のテーマ | `apps/admin/src/components/ThemeProvider.tsx:4` |
| sessionStorage | `tetraboard:room:<roomId>:membership` | ルームの参加資格トークン | `apps/web/src/shared/roomMembership.ts:9` |
| sessionStorage | `tetraboard:membership-storage-check` | 保存できるかの確認（書いてすぐ消す） | `apps/web/src/shared/roomMembership.ts:13` |
| sessionStorage | `tetraboard:room:<roomId>:<instanceId>:invitation-shown` | 招待ダイアログを出した印 | `apps/web/src/features/room/useRoomInvitation.ts:40` |
| sessionStorage | `tetraboard:room:<instanceId>:<playerId か spectator>:formations` | 四人将棋の戦法の通知済み | `apps/web/src/features/room/useShogiFormationNotice.ts:35` |
| sessionStorage | `tetraboard:shogi-promotion:<instanceId>:<playerId>` | 成りの選択 | `apps/web/src/features/room/useShogiPromotion.ts:17` |
| sessionStorage | `tetraboard:hidden:<instanceId>`、`tetraboard:viewer:<instanceId>` | ルーム内チャットの非表示、観戦者の識別 | `apps/web/src/features/room/useRoomChat.ts:45`、`apps/web/src/features/room/useRoomChat.ts:133` |
| sessionStorage | `tetraboard:tournament-chat:<id>:draft` | 大会チャットの下書き | `apps/web/src/features/lobby/LobbyChat.tsx:37` |
| sessionStorage | `tetraboard:matchmaking:<game>:<identity>`（旧 `tetraboard:matchmaking:<identity>`）、`tetraboard:matchmaking-room:<roomId>` | レート戦の待機と入室の復旧 | `apps/web/src/features/matchmaking/matchmakingStorage.ts:8`、`apps/web/src/features/matchmaking/paths.ts:10` |
| sessionStorage | `tetraboard:tournament:<id>:<identity>:queue`、`tetraboard:tournament-room:<roomId>` | 大会の待機と入室の復旧 | `apps/web/src/features/tournaments/tournamentQueueStorage.ts:9` |
| sessionStorage | `tetraboard:practice:<game>`、`tetraboard:practice-options:<game>` | ローカル CPU 対局の途中経過と設定 | `apps/web/src/features/practice/practiceStorage.ts:9`、`apps/web/src/features/practice/practicePreferences.ts:23` |
| sessionStorage | `tetraboard:deletion-receipt` | 退会の状況確認資格 | `apps/web/src/features/privacy/DeletionPage.tsx:13` |
| sessionStorage | `tetraboard:registration-return`、`tetraboard:guest-registration`、`tetraboard:registration-analytics` | 登録後の戻り先、ゲストの登録手続き、登録の計測の文脈 | `apps/web/src/features/account/registrationReturn.ts:18`、`apps/web/src/features/account/guestRegistration.ts:16`、`apps/web/src/features/account/registrationAnalytics.ts:8` |
| sessionStorage | `tetraboard:login-provider-link`、`tetraboard:x-sign-in` | ログイン方法の追加、X ログインの開始時刻 | `apps/web/src/features/account/loginProviders.ts:95`、`apps/web/src/features/account/socialProviders.ts:31` |
| sessionStorage | `tetraboard:supporter-checkout`、`tetraboard:supporter-setup-return` | サポーターの申込からの戻り | `apps/web/src/features/account/supporterCheckoutReturn.ts:1` |
| sessionStorage | `tetraboard:preload-recovery:auto-reloaded` | 読み込み失敗時の自動再読み込みの印 | `apps/web/src/shared/preloadRecovery.ts:5` |

- **根拠**: 上の表の各行
- **区分**: Tetra 共通候補（UI: 設定・ゲスト名）。ルームと対局の復旧は TetraBoard 固有
- **引き継ぎの注意**: ルームの参加資格は sessionStorage にあり、タブを閉じると失われる決まりです。localStorage はオリジンごとなので、ドメインを変えると設定とゲスト名が引き継がれません。サーバーの退会では端末内の保存は消えません（`docs/specs/privacy.md:72`）。

## 食い違い・未決・見直し候補

### docs と実装の食い違い

- 保存期間と退会の扱いで、docs と実装の矛盾は見つかりませんでした。docs に書かれていない実装の決まりは次の 1 点です。
- `docs/specs/privacy.md:65` の保存期間の表は「公開チャット: 発言から7日・各大会で最新500件」とします。実装の 500 件の上限は同じ `tournament_id` の中で数え、NULL（旧総合ロビー）も 1 つのまとまりとして数えます（`apps/worker/src/adapters/community/chatStore.ts:144`）。docs は旧総合ロビーの件数の上限に触れていません。

### 未決

- 決済の証跡の保存期限（本人に結び付いた記録は契約終了から 5 年、退会時は課金停止と返金の完了から 5 年、税務記録は結び付きを外して 7 年）は方針だけで、削除の処理がありません。保存先・対象・起算日は税理士に確認中です。`payment_*` の行を消すのは、証跡の更新とバッジの処理だけです（`docs/runbooks/privacy.md:21`、`apps/worker/src/adapters/payments/supporterBadges.ts:170`）。
- バックアップ・障害ログの保存先と期限は公開前に確かめる扱いのままです（`docs/specs/privacy.md:49`、`docs/runbooks/privacy.md:8`）。
- `rateLimit.key` に better-auth が IP をそのまま入れるかは未確認です（`apps/worker/src/adapters/account/auth.ts:159`）。
- `daily_puzzles` を本番へいつ適用するかは未定です（本番の `d1_migrations` の最後は 0082）。

### 見直し候補

- 毎時の `DELETE FROM session WHERE expiresAt < ?` は ISO 文字列で比べます。旧形式のミリ秒（整数）が残る行は、SQLite の型の比較規則で常に「小さい」と判定され、期限前でも消える可能性があります。`verification` も同じ形です。実データでの影響は未検証です（`apps/worker/src/scheduledMaintenance.ts:111`、`apps/worker/src/adapters/account/sessionExpiry.ts:1`）。
- `notification_events`、`board_posts`、`matches`、`room_match_sequences`、`privacy_room_*`、`deleted_accounts` などは期限削除がなく増え続けます。`privacy_room_players` は本番で 1648 行あり、対局数とともに増えます。
- `registration_flows` と `guest_promotions` には期限による一括削除がなく、完了しなかった手続きが残ります（`apps/worker/src/adapters/account/registrationWrites.ts:21`、`apps/worker/src/adapters/account/guestLinkWrites.ts:147`）。
- 退会の物理削除の対象表は `deletionCleanup.ts` に手で列挙しています。新しい表の追加漏れを型や一覧で防げません（`apps/worker/src/flows/accountPurge/deletionCleanup.ts:54`）。
- 使われていない列（`user.image`、`account.password` など）と旧 Worker 用の索引 `account_user_login_provider_legacy_idx` は、作り直しで持ち込まない候補です（`apps/worker/src/db/schema/auth.ts:84`）。
- `user.isTestUser` を設定する画面や API がなく、手作業の SQL に頼ります（`apps/worker/src/usageEvents/registration.ts:51`）。
