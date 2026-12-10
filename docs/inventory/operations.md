# 運用と外部サービス

Worker の設定（`wrangler.jsonc`）、定期処理、外部サービス、環境変数と秘密、ビルドとデプロイ、ローカル開発の現状を記録します。対象は `develop` の 691195d8 時点です。

## wrangler.jsonc

- Worker は 1 つで、Web 画面・管理画面・HTTP API・WebSocket・定期処理をすべて受け持ちます。入口は `apps/worker/src/worker.ts` です。
- 共通: `compatibility_date` は `2026-09-25`、`compatibility_flags` は `nodejs_compat`、`observability.enabled: true`（Workers Logs）、cron は `0 * * * *`（毎時 0 分、UTC）です。
- 環境は 3 つです。トップレベルがローカル（`wrangler dev` とテスト）、`env.development` が開発、`env.production` が本番です。

| 項目 | ローカル（トップレベル） | 開発 `development` | 本番 `production` |
| --- | --- | --- | --- |
| Worker 名 | `tetraboard-worker` | `tetraboard-dev` | `tetraboard-2026` |
| URL | `http://localhost:5173`（Vite 経由）、Worker は `0.0.0.0:8787` | `https://tetraboard-dev.chaossi-lab.workers.dev` | `https://tetraboard.net`（custom domain） |
| `workers_dev` / `preview_urls` | — | true / false | true / false（workers.dev は 308 で本番ドメインへ転送） |
| D1 `APP_DB` | `tetraboard-lobby-local`（ID はゼロ始まりの仮値） | `tetraboard-dev-db`（`remote: false`） | `tetraboard-2026-prod-db`（`remote: false`） |
| R2 `OBJECT_STORAGE` | `tetraboard-2026-objects-local` | `tetraboard-dev-objects` | `tetraboard-2026-objects-prod` |
| 静的アセット `ASSETS` | なし（Vite が配信） | `./dist/assets`、`run_worker_first: true`、`not_found_handling`・`html_handling` は `none` | 同左 |
| Durable Object | `GAME_ROOM`、`TOURNAMENT_COORDINATOR`、`MATCHMAKING_COORDINATOR`、`CPU_CAPACITY`（すべて SQLite） | 同左 | 同左 |
| Analytics Engine `USAGE_EVENTS` | `tetraboard_usage_events_local` | `tetraboard_usage_events_dev` | `tetraboard_usage_events` |
| Analytics SQL `ANALYTICS_SQL` | あり | あり | あり |
| Service binding `AI_GATEWAY` | なし | `tetraboard-ai-dev` | `tetraboard-ai-prod` |
| `routes` | — | `[]` | `tetraboard.net`（`custom_domain: true`） |

- `remote: false` はローカルで `--env` を付けて動かすときにリモートへ繋がない指定で、配信した Worker はそれぞれの D1・R2 を使います。
- Durable Object の `migrations`（クラスの作成履歴）は `wrangler.jsonc` になく、`exports` の `storage: "sqlite"` で宣言しています。この書き方の公式な位置付けは未確認です。`"analytics": { "binding": "ANALYTICS_SQL" }` も同じく未確認ですが、CI の `deploy:dry-run` は通っています。
- `worker.ts` の振る舞い: 本番の `APP_ORIGIN` のとき、`tetraboard-2026.chaossi-lab.workers.dev` と `http://tetraboard.net` を同じパスとクエリで 308 転送します。開発の `APP_ORIGIN` では 101 以外の全応答に `X-Robots-Tag: noindex, nofollow` を付けます。API は `/api/*` と、互換のため `/` 直下の両方で受けます（`ASSETS` がある環境では `/api` 以外は画面側へ行きます）。

- **根拠**: `apps/worker/wrangler.jsonc:1`、`apps/worker/wrangler.jsonc:64`、`apps/worker/wrangler.jsonc:70`、`apps/worker/wrangler.jsonc:96`、`apps/worker/wrangler.jsonc:111`、`apps/worker/wrangler.jsonc:160`、`apps/worker/src/worker.ts:102`、`apps/worker/src/worker.ts:109`、`apps/worker/src/worker.ts:170`
- **区分**: Tetra 共通候補（運営: 配信の基盤）
- **引き継ぎの注意**: 本番の Worker・D1・R2 の名前と ID は変えない決まりです（`docs/runbooks/deploy.md:56`）。D1 の ID は `OAUTH_WRITE_DB_ID` と一致させる必要があり、DB を替えると新規登録と決済の書き込みが止まります（[data.md](data.md#認証とアカウントの表)）。

## 定期処理（cron）

- `scheduled` は `runScheduledMaintenance` を呼び、次の順に 1 つずつ実行します。1 つが失敗しても残りを続け、最後に失敗したジョブ名をまとめて例外にします。ログにはジョブ名・結果・所要時間だけを出し、例外の内容は出しません。

| 順 | ジョブ名 | 内容 |
| --- | --- | --- |
| 1 | `account-deletions` | 退会の処理を進める。DO の除去、マッチング・大会からの除去、フィードバックと画像の削除、プロバイダーのトークン解除、D1 の物理削除。失敗は次回に再試行 |
| 2 | `lobby-chat` | 公開チャットの 7 日を過ぎた発言・再送台帳・通報を削除。退会者の発言を削除し、通報の名前を伏せる |
| 3 | `board-reports` | 掲示板の通報を 7 日で削除。退会者の名前と ID を除去 |
| 4 | `kpi-monthly` | 前月（日本時間）の KPI が `kpi_monthly` になければ、Analytics Engine と D1 から集計して保存 |
| 5 | `feedback` | 期限（180 日）・削除済み・1 日以上未完成のフィードバックを 100 件まで R2 とともに削除。孤立した添付と期限切れの回数制限を削除 |
| 6 | `reports` | ルーム内チャットの期限切れ通報を削除 |
| 7 | `account-reservations` | 30 秒以上確定しない席予約を GameRoom に照合して回収 |
| 8 | `matchmaking` | 全待機列の `MatchmakingCoordinator.cleanupReleasedGroups()` |
| 9 | `tournaments` | 公開済みで未確定の大会を 100 件まで復旧（待機の予約の掃除を含む） |
| 10 | `match-claims` | 保存待ちの対局の引き継ぎ（`match_participant_accounts` の `pending`）を 25 局まで再試行 |
| 11 | `avatars` | 削除待ちのアイコンを 100 件まで、参照がなければ R2 から削除 |
| 12 | `profile-headers` | 期限切れのヘッダー画像の操作を片付け、R2 の孤立画像を走査（決済の書き込みが開いているときだけ） |
| 13 | `expired-credentials` | `login_provider_links`、`deletion_provider_releases`（10 分）、`guest_sessions`、`guest_oauth_flows`、`session`、`verification`、`deletion_provider_authorizations`、`deletion_flows`、`oauth_legal_consents`、`registration_oauth_states`、`deletion_challenges` の期限切れと、24 時間前の `rateLimit` を 1 つの batch で削除 |
| 14 | `room-index-retention` | 閉じて 30 日の `room_index` を、DO に確認して毎時 25 件まで削除（削除と点検は定数で有効） |
| 15 | `payment-reconcile` | Stripe の設定がそろうか `PAYMENT_ACCOUNT_SETUP_ID` があるときだけ。契約の照合、申込・解約・退会の返金の再試行を並行して実行 |

- `payment-reconcile` は、`PAYMENT_ACCOUNT_SETUP_ID` が設定されている間は照合を止めます。Stripe の設定は `STRIPE_SECRET_KEY`・`STRIPE_PRICE_ID`・`PAYMENT_CORRELATION_SECRET`・`STRIPE_WEBHOOK_SECRET` がそろい、鍵の種類（本番は `sk_live_`/`rk_live_`、それ以外は `_test_`）が `APP_ORIGIN` と合うときだけ有効です。

- **根拠**: `apps/worker/wrangler.jsonc:67`、`apps/worker/src/worker.ts:159`、`apps/worker/src/scheduledMaintenance.ts:29`、`apps/worker/src/scheduledMaintenance.ts:50`、`apps/worker/src/scheduledMaintenance.ts:102`、`apps/worker/src/adapters/payments/config.ts:9`、`apps/worker/src/adapters/payments/reconciliation.ts:21`
- **区分**: Tetra 共通候補（運営: 定期処理の枠組み）。各ジョブの中身はほぼ TetraBoard 固有
- **引き継ぎの注意**: 毎時 1 回で件数の上限があるため、たまった作業は数時間かけて進みます。ジョブは直列なので、前のジョブが遅いと後ろが遅れます。各表の保存期間は [data.md](data.md) にあります。

## 外部サービス

| サービス | 用途 | 接続 | 状態 |
| --- | --- | --- | --- |
| Cloudflare Workers・D1・R2・Durable Objects | 本体 | binding | 稼働中 |
| Cloudflare Workers Analytics Engine と SQL | 利用計測と KPI | `USAGE_EVENTS`、`ANALYTICS_SQL` | 稼働中。保持 3 か月 |
| Cloudflare Web Analytics | ページの閲覧統計 | 本番ビルドの HTML にビーコンを差し込む（`VITE_PUBLIC_ORIGIN` が本番のときだけ） | 稼働中 |
| Cloudflare Containers（AI） | レート戦の CPU（四人将棋、四人リバーシ、将棋、リバーシ） | Service binding `AI_GATEWAY` → `tetraboard-ai-dev` / `tetraboard-ai-prod`（`packages/ai/cloudflare/wrangler.jsonc`）。認証は `AI_SERVICE_TOKEN` | 稼働中。本番は `AI_RATED_ONLY=true` でレート戦だけ |
| Google OAuth | ログイン、管理者の本人確認 | better-auth。scope `openid email profile`、`accessType: online`。退会時に `https://oauth2.googleapis.com/revoke` で解除 | 稼働中 |
| Discord OAuth | ログイン | better-auth。scope `identify email`。退会時に `https://discord.com/api/oauth2/token/revoke` | 稼働中 |
| X OAuth 2.0 | ログイン | better-auth の twitter。scope `tweet.read users.read`、メールは取らない。退会時に `https://api.x.com/2/oauth2/revoke`。前払いのクレジット制 | 開発だけ secret 登録済み。本番は未登録 |
| Stripe | サポーターの決済 | `stripe` SDK、API 版 `2026-11-18.endive`、Webhook `POST /api/payments/stripe/webhook`（7 種のイベント） | 凍結中（ADR 0025）。本番の受付の secret は登録しない |
| GitHub Actions | CI と配信 | `.github/workflows/ci.yml` | 稼働中 |
| 1Password | 運用者の秘密の保管（X の OAuth など） | 運用者の手作業 | 運用 |

- 使っていないもの: メール送信（問い合わせ `support@tetraboard.net` は運営者の手作業）、Cloudflare Access、Turnstile、Workers KV、Queues、外部の解析サービス。
- 管理画面の保護は Cloudflare Access ではなく、`ADMIN_ACCOUNT_IDS` に含まれる本人が Google でログインしたセッションです。
- 開発者向けの外部ツール（対局参加 BOT、ローカル AI の Chrome 拡張）は [cpu-ai-tools.md](cpu-ai-tools.md) にあります。

- **根拠**: `apps/worker/src/adapters/account/auth.ts:62`、`apps/worker/src/adapters/account/twitterOAuth.ts:15`、`apps/worker/src/adapters/privacy/revokeProviderToken.ts:22`、`apps/worker/src/adapters/room/ai/aiService.ts:27`、`apps/worker/src/adapters/room/ai/aiService.ts:44`、`apps/worker/src/adapters/payments/stripe.ts:34`、`apps/worker/src/routes/paymentWebhookRoutes.ts:17`、`apps/web/build/webAnalytics.ts:13`、`apps/worker/src/admin/auth.ts:24`、`docs/runbooks/deploy.md:138`、`docs/runbooks/deploy.md:306`、`docs/runbooks/deploy.md:365`、`docs/runbooks/deploy.md:223`
- **区分**: OAuth・決済・計測は Tetra 共通候補（認証／課金／計測）。AI コンテナは TetraBoard 固有
- **引き継ぎの注意**: OAuth の callback は環境ごとに `/api/auth/callback/<provider>` と `/api/account/login-providers/callback/<provider>` の 2 本です（`docs/runbooks/deploy.md:310`）。Tetra ID へ移すと callback とクライアントの登録をやり直します。X は残高が尽きるとログインできなくなります。

## 環境変数と秘密

「vars」は `wrangler.jsonc` に値を書く設定、「secret」は `wrangler secret put` で登録する値です。値はここに書きません。ローカルは `apps/worker/.dev.vars`（追跡しない。雛形は `apps/worker/.dev.vars.example`）に書きます。

| 名前 | 種類 | 使う場所 | 環境ごとの扱い |
| --- | --- | --- | --- |
| `APP_ORIGIN` | vars | `apps/worker/src/worker.ts:110` ほか 99 か所（Origin 検査、Cookie の Secure、本番判定、Stripe の livemode） | 3 環境とも設定 |
| `OAUTH_WRITE_DB_ID` | vars | `apps/worker/src/adapters/account/oauthWriteBoundary.ts:9`、`apps/worker/src/flows/accountPurge/processDeletions.ts:14` | 各環境の D1 の ID と同じ値 |
| `USAGE_EVENTS_DATASET` | vars | `apps/worker/src/kpi/report.ts:19` | 各環境のデータセット名 |
| `DAILY_PUZZLE_ENABLED` | vars | `apps/worker/src/adapters/dailyPuzzle/dailyPuzzles.ts:168`、`apps/worker/src/publicAssets.ts:95`、`apps/worker/src/dailyPuzzleOgp/serve.ts:29` | ローカル false、開発 true、本番 false |
| `MATCHMAKING_ENABLED`（四人リバーシ） | vars | `apps/worker/src/adapters/matchmaking/ratedMatchmaking.ts:78` | ローカル false、開発・本番 true |
| `SHOGI_MATCHMAKING_ENABLED`、`REVERSI_MATCHMAKING_ENABLED`、`FOUR_SHOGI_MATCHMAKING_ENABLED` | vars | `apps/worker/src/adapters/matchmaking/ratedMatchmaking.ts:59`、`:68`、`:92` | 開発・本番 true（AI が有効なときだけ効く） |
| `AI_SHOGI_ENABLED`、`AI_REVERSI_ENABLED` | vars | `apps/worker/src/adapters/room/ai/shogiAi.ts:12`、`apps/worker/src/adapters/room/ai/reversiAi.ts:11` | 開発・本番 true |
| `AI_RATED_ONLY` | vars | `apps/worker/src/adapters/room/ai/aiService.ts:21` | 開発 false、本番 true |
| `AI_SERVICE_TIMEOUT_MS`、`AI_FOUR_REVERSI_TIMEOUT_MS` | vars | `apps/worker/src/adapters/room/ai/aiService.ts:29`、`:34` | 開発・本番 5000 / 10000 |
| `AI_WARMUP_ENABLED` | vars | `apps/worker/src/flows/matchmakingRoom/prepareStorage.ts:40` | 開発・本番 true |
| `FOUR_SHOGI_DIAGNOSTICS` | vars | `apps/worker/src/fourShogiDiagnostics.ts:6` | 開発・本番 true |
| `AI_SERVICE_URL` | .dev.vars | `apps/worker/src/adapters/room/ai/aiService.ts:48` | ローカルだけ（`AI_GATEWAY` がない環境で直接接続） |
| `AI_SERVICE_LEVEL2_PROFILE`、`AI_SERVICE_LEVEL2_LIMITS` | .dev.vars | `apps/worker/src/adapters/room/ai/aiServiceProfiles.ts:84` | ローカルの検証用 |
| `AI_SERVICE_TOKEN` | secret | `apps/worker/src/adapters/room/ai/fourShogiAi.ts:120`、`apps/worker/src/adapters/room/ai/ratedAiWarmup.ts:28` | 開発・本番。AI Worker 側にも同じ値を登録 |
| `STRIPE_PRICE_ID` | vars（ローカルは .dev.vars） | `apps/worker/src/adapters/payments/config.ts:10` | 開発・本番で別の価格 ID |
| `SUPPORTER_CHECKOUT_ENABLED` | vars（本番は secret） | `apps/worker/src/adapters/payments/supporterOffer.ts:35`、`apps/worker/src/adapters/payments/supporterOfferVersions.ts:186` | ローカル・開発 false。本番は vars になく、受付時に secret で登録する手順 |
| `BETTER_AUTH_SECRET` | secret | `apps/worker/src/adapters/account/authTokens.ts:5` | 開発・本番。ローカル（http）は固定の既定値 |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | secret | `apps/worker/src/adapters/account/auth.ts:72` | 開発・本番 |
| `DISCORD_CLIENT_ID`、`DISCORD_CLIENT_SECRET` | secret | `apps/worker/src/adapters/account/auth.ts:65`、`apps/worker/src/adapters/privacy/revokeProviderToken.ts:27` | 開発・本番 |
| `X_CLIENT_ID`、`X_CLIENT_SECRET` | secret | `apps/worker/src/adapters/account/twitterOAuth.ts:5` | 開発は登録済み、本番は未登録。両方そろうときだけ X を出す |
| `LOGIN_PROVIDER_LINKING_ENABLED` | vars | `apps/worker/src/routes/loginProviderRoutes.ts:124` | どの環境にも未設定（既定で有効。`"false"` で停止） |
| `ADMIN_ACCOUNT_IDS` | secret | `apps/worker/src/admin/auth.ts:5`、`apps/worker/src/routes/feedbackRoutes.ts:82`、`apps/worker/src/routes/loginProviderRoutes.ts:140` | 開発・本番。内部 `user.id` の JSON 配列（1〜32 件） |
| `MODERATOR_TOKEN` | secret | `apps/worker/src/routes/roomReportRoutes.ts:74` | 開発・本番。ルーム内チャットの通報 API の Bearer |
| `FEEDBACK_HASH_SECRET` | secret | `apps/worker/src/routes/feedbackRoutes.ts:45`、`apps/worker/src/flows/accountPurge/feedbackAccountHash.ts:5` | 開発・本番（32 文字以上）。ローカルは固定の既定値 |
| `STRIPE_SECRET_KEY`、`STRIPE_WEBHOOK_SECRET`、`PAYMENT_CORRELATION_SECRET` | secret | `apps/worker/src/adapters/payments/config.ts:10`、`:19` | 開発だけ登録（sandbox）。本番は凍結中で未登録 |
| `PAYMENT_ACCOUNT_SETUP_ID` | secret | `apps/worker/src/scheduledMaintenance.ts:83`、`apps/worker/src/adapters/payments/supporterRecovery.ts:25` | Stripe アカウントの初回登録の間だけ置き、終わったら消す |
| `SUPPORTER_SANDBOX_ACCOUNT_ID`、`SUPPORTER_PORTAL_CONFIGURATION_ID`、`SUPPORTER_PORTAL_PAYMENT_METHOD_CONFIGURATION_ID` | secret | `apps/worker/src/adapters/payments/supporterOffer.ts:36`、`apps/worker/src/adapters/payments/supporterPortal.ts:17` | 開発の試験用 |
| `SUPPORTER_CHECKOUT_OFFER_VERSION`、`SUPPORTER_LIVE_ACCOUNT_ID` | secret | `apps/worker/src/adapters/payments/supporterOfferVersions.ts:190`、`:194` | 本番の受付開始時の手順用（凍結中は未登録） |

- GitHub の Repository secrets: `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`AI_SERVICE_TOKEN_PRODUCTION`（本番 AI の配信後の確認用）。
- Web のビルド時の変数: `VITE_PUBLIC_ORIGIN`（既定 `https://tetraboard.net`。canonical と Web Analytics の判定）、`VITE_SEARCH_INDEXABLE`（`"false"` で noindex）、`VITE_APP_REVISION`（フィードバックに付けるビルド名）。
- 本番と開発に実際に登録されている secret の名前は確かめていません（未確認）。上の「環境ごとの扱い」は docs の手順からの推定です。

- **根拠**: `apps/worker/wrangler.jsonc:7`、`apps/worker/wrangler.jsonc:77`、`apps/worker/wrangler.jsonc:166`、`apps/worker/.dev.vars.example:1`、`.github/workflows/ci.yml:200`、`apps/web/src/seo/lobbyMetadata.ts:3`、`apps/web/vite.config.ts:18`、`docs/runbooks/deploy.md:40`、`docs/runbooks/deploy.md:54`、`docs/runbooks/deploy.md:148`、`docs/runbooks/deploy.md:213`、`docs/runbooks/deploy.md:339`、`docs/runbooks/deploy.md:374`、`docs/development.md:1426`
- **区分**: Tetra 共通候補（認証・課金・運営）。ゲームと AI の切り替えは TetraBoard 固有
- **引き継ぎの注意**: `BETTER_AUTH_SECRET` と `FEEDBACK_HASH_SECRET` は保存データの暗号化・ハッシュの鍵を兼ねるので、変えると退会時の解除と照合ができなくなります。`.dev.vars.example` は型生成の入力なので、secret の名前を足すときは同じ変更で更新します（`docs/runbooks/local-dev.md:66`）。

## ビルドとデプロイ

- ビルド: `bun run build` が Web（`apps/web`）と管理画面（`apps/admin`）を Vite でビルドし、`scripts/buildAssets.ts` が `apps/worker/dist/assets/` に Web の `dist` を、その下の `admin/` に管理画面の `dist` をコピーします。開発用は `bun run build:development`（`VITE_PUBLIC_ORIGIN` を開発 URL、`VITE_SEARCH_INDEXABLE=false`）です。
- ブランチと配信先: `develop` への push は開発環境、`main` への push は本番へ、CI の成功後に自動で配信します。Cloudflare の Git 連携は使いません。`develop` へは作業ブランチをスカッシュマージし、`develop` から `main` へはマージコミットで取り込みます。
- CI（`.github/workflows/ci.yml`）は `main` と `develop` への push と PR で動き、3 つのジョブがあります。
  - `checks`（15 分まで、mise で版を固定）: 依存の導入、AI に関わる差分の判定、個人設定が混ざらないことの検査、`bun scripts/ci/run.ts check`（整形・lint・型・テスト）、ビルド、`buildAssets.ts` と本番・開発の `deploy:dry-run`。push のときは対象環境のアセットを 7 日保持の成果物にします。
  - `ai`（40 分まで）: AI に関わる差分があるときと `main` への push で、`check:ai`、4 コンテナのイメージ検証、AI Worker の dry-run。
  - `deploy`: `checks` が成功し、`ai` が成功か skip のときの push だけ。環境ごとに同時実行を禁じ、途中で取り消しません。手順は、ブランチの先頭がこの実行の SHA かを確認 → `scripts/ci/deletionDeployment.ts` で退会の未完了の解除と OAuth 境界を確認 → 本番で AI の差分があれば AI Worker を先に配信して `verify:deployment` → もう一度先頭を確認 → D1 migration を適用 → 先頭を確認 → Worker を `--tag tb264-oauth-revocation-order-v2` で配信 → `scripts/checkDeployment.ts` で公開確認。先頭が変わっていたら配信を飛ばします。
- `deletionDeployment.ts` は、`oauth_write_boundary` が `preparing` か、この環境の D1 で `open` かを確かめ、本人を特定できない未完了の解除や、旧 Worker の移行中の退会があれば配信を止めます。
- `checkDeployment.ts` はトップページの HTML、`/api/healthz`、公開ルーム一覧の形、四人将棋の戦法画像、`robots.txt` とサイトマップ（本番だけ中身を検査）を、タイムアウトと最大 5 回の再試行つきで確かめます。
- 開発の AI Worker（`tetraboard-ai-dev`）は CI では配信せず、手で `bun run --cwd packages/ai deploy:cloud:development` を実行します。
- migration は旧コードでも動く追加変更を基本とし、自動で巻き戻しません。失敗したらデプロイへ進みません。
- デプロイの曜日の決まり: 本番デプロイは月〜木に行います。大会のある土日と前日の金曜は行いません。DB と Durable Object の切り替えは平日の日中に行います。`main` へのマージが本番デプロイの契機なので、リリース PR のマージもこの決まりに従います。secret の登録も Worker の新しい版を作るので同じ扱いです。
- マージと本番デプロイには毎回、開発者の明示的な承認が要ります。

- **根拠**: `package.json:20`、`scripts/buildAssets.ts:1`、`.github/workflows/ci.yml:3`、`.github/workflows/ci.yml:12`、`.github/workflows/ci.yml:140`、`.github/workflows/ci.yml:160`、`.github/workflows/ci.yml:186`、`.github/workflows/ci.yml:218`、`scripts/ci/deletionDeployment.ts:33`、`scripts/checkDeployment.ts:64`、`apps/worker/package.json:6`、`docs/runbooks/deploy.md:64`、`docs/runbooks/deploy.md:94`、`docs/runbooks/deploy.md:349`、`AGENTS.md:27`、`docs/development.md:180`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: 本番配信の前に AI を配信するため、AI の API は更新前のアプリも受ける互換更新にします（`docs/runbooks/deploy.md:151`）。退会の解除が残っている間は配信が止まる仕組みがあり、新しいモノレポの CI でも同じ前提を守る必要があります。

## OAuth 書き込み境界と D1 の復元の運用

- `scripts/ci/oauthBoundary.ts` が、`oauth_write_boundary` の点検（`inspect`）、開放（`open`）、封印（`seal`、`drain`）、復元（`capture`、`stage`、`reopen`）を行います。運用者が Cloudflare の認証と `BETTER_AUTH_SECRET` を用意した端末で、リポジトリのルートから実行します。
- D1 を復元するときは、公開経路と退会ジョブの書き込みを止め、退会の台帳と未完了のジョブを確保してから戻します。台帳を古い時点へ巻き戻して公開しません。
- 決済は D1 の復元後に再照合します（`docs/runbooks/deploy.md:444`）。

- **根拠**: `scripts/ci/oauthBoundary.ts:95`、`docs/runbooks/privacy.md:9`、`docs/runbooks/privacy.md:63`、`docs/runbooks/deploy.md:277`
- **区分**: Tetra 共通候補（運営: 認証データの保全）
- **引き継ぎの注意**: この仕組みは「同じ D1 を使い続ける」前提です。新しいモノレポで DB を作り直すときは、境界の開け方と退会の台帳の移し方を先に決めます。詳細は [account-auth.md](account-auth.md) にあります。

## ローカル開発

- 版は `mise.toml`（Bun 1.4.4、Node 22.23.3、Rust 1.99.1）で固定し、初回は `mise install` と `bun install` を実行します。古い Bun が PATH にあるときは `mise exec --` を付けます。
- `bun run dev` がローカル D1 の migration（`db:migrate:local`）を当ててから、3 つを同時に起動します。
  - Web: Vite（`5173`、`0.0.0.0`）。`/api` を `127.0.0.1:8787`（WebSocket 含む）、`/admin` を `127.0.0.1:5174` へ中継。
  - Worker: `wrangler dev`（`0.0.0.0:8787`）。D1 と DO の状態は `apps/worker/.wrangler/state` に残ります。
  - 管理画面: Vite（`127.0.0.1:5174`、`/api` を 8787 へ中継）。
- 秘密は `apps/worker/.dev.vars` に置きます。`APP_ORIGIN` が http のローカルでは、`BETTER_AUTH_SECRET` と `FEEDBACK_HASH_SECRET` に固定の既定値が使われ、better-auth のレート制限と Secure Cookie は無効です。
- 本番構成の確認は `bun run --cwd apps/worker db:migrate:preview` と `preview:production`（`127.0.0.1:8788`、DB は `.wrangler/production-preview`）で行います。
- PR の前に `bun run check` を通します。`packages/ai` は含まず `bun run check:ai` で検証します。コミット時は husky が `scripts/preCommit.ts` を実行します。
- テストの範囲と個人設定からの分離は `docs/testing.md` にあります。

- **根拠**: `mise.toml:1`、`package.json:10`、`apps/worker/package.json:11`、`apps/web/vite.config.ts:54`、`apps/admin/package.json:6`、`apps/admin/vite.config.ts:9`、`apps/worker/wrangler.jsonc:26`、`apps/worker/src/adapters/account/authTokens.ts:3`、`apps/worker/src/adapters/account/auth.ts:159`、`docs/runbooks/local-dev.md:11`、`.husky/pre-commit:1`
- **区分**: Tetra 共通候補（運営: 開発環境）
- **引き継ぎの注意**: ローカルには `ASSETS` がなく、本番と画面の配信経路が違います。HTML の差し込みや `/admin` の保護は `preview:production` でしか確かめられません。

## 食い違い・未決・見直し候補

### docs と実装の食い違い

- `docs/runbooks/deploy.md:25` の本番の表は Durable Object を `GAME_ROOM` だけ載せていますが、実装は 4 クラスです（`apps/worker/wrangler.jsonc:118`）。
- `docs/runbooks/local-dev.md:18` は作成と入室の要求に `X-Legal-Consent: 2026-10-21` を付けるとしますが、現在の版は `2026-11-26` で、違う版は拒否されます（`packages/protocol/src/legalConsent.ts:2`、`apps/worker/src/flows/accountSeats/entryProfile.ts:16`）。
- `docs/adr/0005-posthog-and-admin.md:21` は管理画面を Cloudflare Access で保護し、アカウント ID の一覧による認可をやめるとしますが、実装は `ADMIN_ACCOUNT_IDS` と Google のセッションで判定し、Access は使っていません（`apps/worker/src/admin/auth.ts:24`）。ADR の状態欄はこの部分を有効のままにしています（`docs/adr/0005-posthog-and-admin.md:3`）。
- `docs/runbooks/local-dev.md:12` は開発サーバーが「どちらもLANから接続できます」としますが、管理画面の Vite は `127.0.0.1` だけで待ち受けます（`apps/admin/vite.config.ts:9`）。

### 未決

- 本番に X の secret を登録する時期（X の処理を含む版の配信、本番の callback、規約とポリシーの公開がそろってから）は未定です（`docs/runbooks/deploy.md:349`）。
- Premium の凍結を解く時期と手順の実施は未定です（`docs/runbooks/deploy.md:221`）。
- 本番と開発に実際に登録されている secret の一覧は確かめていません（未確認）。
- `exports` による Durable Object の宣言と `analytics` の binding が、wrangler の公式文書でどう位置付けられているかは未確認です（`apps/worker/wrangler.jsonc:19`、`apps/worker/wrangler.jsonc:52`）。

### 見直し候補

- CI の `deploy` ジョブだけは mise を使わず、`setup-node` の Node 22 と `setup-bun` の 1.4.4 を直接指定しています。`mise.toml` を更新しても配信ジョブの版が追従しません（`.github/workflows/ci.yml:175`、`mise.toml:1`）。
- 毎時のジョブは直列で、退会・決済・索引の掃除が 1 本の cron に集まっています。1 つが遅いと後ろのジョブが遅れます（`apps/worker/src/scheduledMaintenance.ts:52`）。
- `packages/ai/cloudflare/wrangler.jsonc` のトップレベルは削除済みの検証用 Worker `tetraboard-ai-validation` のままで、`deploy:cloud`（環境指定なし）を実行すると再作成されます。docs は再作成しないとしています（`packages/ai/cloudflare/wrangler.jsonc:3`、`docs/development.md:180`）。
- `LOGIN_PROVIDER_LINKING_ENABLED` は既定で有効で、止めるには vars を足した版の配信が要ります（`apps/worker/src/routes/loginProviderRoutes.ts:124`、`docs/runbooks/deploy.md:300`）。
- `SUPPORTER_CHECKOUT_ENABLED` は開発の vars では `"false"` 固定のため、開発へ配信するたびに手で開いた受付が閉じます（`apps/worker/wrangler.jsonc:169`、`docs/runbooks/deploy.md:395`）。
- `local-dev.md` には四人リバーシだけの時代の手順（`POST /rooms` の本文など）が多く残っています。作り直しでは手順として使わず、現行の API は [api.md](api.md) を見ます（`docs/runbooks/local-dev.md:20`）。
