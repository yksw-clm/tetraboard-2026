# HTTP API の一覧

Worker（`apps/worker/src/worker.ts`）が受ける HTTP の入口をすべて並べます。JSON の API、HTML や画像を返すパス、転送を含みます。WebSocket の中身は [realtime.md](realtime.md)、各機能の振る舞いは各担当のファイルに任せます。

## 共通の決まり

### 入口の振り分け

- 本番（`APP_ORIGIN` が `https://tetraboard.net`）では、`tetraboard-2026.chaossi-lab.workers.dev` へのアクセスと `http://tetraboard.net` を、パスとクエリを保ったまま `https://tetraboard.net` へ 308 で転送します。HTML・API・WebSocket の処理より先です。
- `ASSETS` の束縛がある環境（本番・開発）では、`/api` と `/api/*` だけを Hono の API へ渡します。それ以外は静的資産と HTML の処理（下の「HTML・画像・転送のパス」）へ回します。
- Hono は同じ API を `/api` 付きと付かないパスの両方に登録します。`ASSETS` のないローカルの Worker では接頭辞なしでも API に届きます。この文書のパスは接頭辞を省いて書きます。ブラウザからは常に `/api` 付きで呼びます。
- 静的資産の設定は `run_worker_first: true`、`not_found_handling: "none"`、`html_handling: "none"` です。すべての要求を Worker が先に受け、SPA の振り分けも Worker が行います。
- 未登録のパスは `text/plain` の `Not Found`（404）です。
- 開発環境（`APP_ORIGIN` が `https://tetraboard-dev.chaossi-lab.workers.dev`）では、101 以外のすべての応答に `X-Robots-Tag: noindex, nofollow` を付けます。
- 全応答は `withAccountSessionCookies` を通ります。処理中にセッション Cookie の更新があれば、応答が同名の Cookie を明示していない限り `Set-Cookie` を足します。
- 毎時（`0 * * * *`）の定期処理は `scheduled` から `runScheduledMaintenance` を呼びます。中身は [operations.md](operations.md) に任せます。
- **根拠**: `apps/worker/src/worker.ts:106-179`、`apps/worker/wrangler.jsonc:111-117`、`apps/worker/wrangler.jsonc:67-69`、`apps/worker/src/adapters/account/auth.ts:42-60`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: `/api` なしの API 登録は「既存の Worker 直接アクセス」の互換のために残っています（`apps/worker/src/worker.ts:101-102`）。作り直しで捨てるかは未決です。

### 認証の種類

この文書の「認証」の列は次の語を使います。

| 語 | 意味 |
| --- | --- |
| 不要 | 誰でも呼べます。Cookie があれば本人向けの項目を足すものを含みます。 |
| ゲスト可 | ゲストか登録者のセッション（`accountIdentity`）が要ります。 |
| 登録者 | ゲストでない登録アカウントのセッションが要ります。 |
| 参加者 | ゲストか登録者で、初回のプロフィール設定（ゲストは名前の設定）を終えていることが要ります。 |
| 管理者 | `ADMIN_ACCOUNT_IDS`（JSON 配列、1〜32 件）に含まれるアカウントで、そのセッションが Google でログインしたものであることが要ります。Google 以外は 403（`google_reauth_required`）、設定がなければ 503 です。 |
| 参加資格 | `Authorization: Bearer <64 桁の 16 進>` のルームの参加資格（または観戦用トークン）です。 |
| 登録フロー | `Authorization: Bearer <登録の秘密>` の、終局後の登録引き継ぎの資格です。 |
| モデレーター | `Authorization: Bearer <MODERATOR_TOKEN>`。秘密がなければ 503 です。比較は定数時間です。 |
| Stripe 署名 | `Stripe-Signature` の検証です。 |

- ゲストのセッションは `tetraboard-2026.guest` の Cookie、登録者は Better Auth の `tetraboard-2026.session_token`（本番は `__Secure-` 付き）です。
- **根拠**: `apps/worker/src/admin/auth.ts:4-56`、`apps/worker/src/routes/guestSession.ts:8`、`apps/worker/src/adapters/account/auth.ts:150-160`、`apps/worker/src/routes/roomReportRoutes.ts:24-35`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: 管理者は環境変数のアカウント ID 一覧と「Google でログインしたセッション」で決まります。役割の表はありません。詳しくは [account-auth.md](account-auth.md) と [admin-analytics.md](admin-analytics.md)。

### Origin の検査（CSRF 対策）

- CSRF トークンはありません。書き込みの要求は `Origin` ヘッダーが `APP_ORIGIN` と完全に一致することで守ります。各ルートが個別に検査し、不一致は 403 です。
- 文言はルートごとに違います（`{ message: "操作元を確認できません。" }`、`{ code: "wrong_origin" }`、本文なしの 403 など）。
- 例外として、Origin を見ない書き込みがあります。
  - `POST /rooms`、`POST /rooms/:id/players`: Cookie の本人がいるときだけ Origin を検査します。Cookie なし（名前だけの参加）では `X-Legal-Consent` だけを見ます。
  - `POST /rooms/:id/leave`、`POST /rooms/:id/viewers`、`POST /rooms/:id/reports`: 参加資格の Bearer で守り、Origin は見ません。
  - `POST /avatar-frames`: 読み取り専用の照会で、Origin を見ません。
  - `POST /payments/stripe/webhook`、`/admin/reports*`: 署名か秘密で守ります。
- 同意を求める書き込みは、`X-Legal-Consent` ヘッダーが現行の規約版（`legalVersion`）と一致することも求めます（ゲスト作成、ルームの作成と参加、レート戦、大会の POST、ソーシャルログインの開始）。
- **根拠**: `apps/worker/src/routes/accountRoutes.ts:69-71`、`apps/worker/src/flows/accountSeats/entryProfile.ts:15-38`、`apps/worker/src/routes/tournamentsParticipation.ts:1-17`、`apps/worker/src/routes/guestRoutes.ts:47-51`、`apps/worker/src/routes/accountAuthRoutes.ts:100-105`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: 検査が各ルートに散らばっています。作り直しでは共通の middleware にまとめ、上の例外を意図して残すかを決める必要があります。

### レート制限

| 対象 | 制限 | 超過時 | 根拠 |
| --- | --- | --- | --- |
| `POST /account/setup`、`PATCH /account/profile` | アカウントごとに 1 分 20 回（最初の要求から 60 秒の固定窓） | 429 | `apps/worker/src/routes/accountRoutes.ts:75-83` |
| `POST /account/guest`（新規作成） | `CF-Connecting-IP` の HMAC ごとに 1 分 20 回 | 429 | `apps/worker/src/routes/guestRoutes.ts:87-90`、`packages/contexts/account/src/use-cases/guestAccounts.ts:82-85` |
| `POST /account/login-providers/link` | アカウントごとに連携の有効期限の間 5 回 | 503 | `apps/worker/src/adapters/account/loginProviderLinks.ts:87-97`、`apps/worker/src/routes/loginProviderRoutes.ts:137-138` |
| Better Auth の入口 | Better Auth の既定（ローカルでは無効、D1 に記録） | Better Auth の応答 | `apps/worker/src/adapters/account/auth.ts:159` |
| 掲示板の投稿・返信、通報 | 掲示板の規則 | 429 | `apps/worker/src/routes/boardRoutes.ts:200-215`、[community.md](community.md) |
| 大会チャットの通報、ルームの発言の通報 | 通報回数の上限 | 429 | `apps/worker/src/routes/lobbyChatRoutes.ts:154-157`、`apps/worker/src/routes/roomReportRoutes.ts:58-61` |
| ルームのチャットとスタンプ（WebSocket） | 1 人 3 秒に 1 件 | `rate_limited` | [realtime.md](realtime.md) |

- 1〜3 行目は D1 の `rateLimit` 表を使います。1 日より古い行は毎時の処理で消します（`apps/worker/src/scheduledMaintenance.ts:120`）。
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: Cloudflare のレート制限ルール（ルームの作成・入室・WebSocket を IP ごとに抑える）は、[デプロイの手順書の「Cloudflare のレート制限ルール」](../runbooks/deploy.md#cloudflare-のレート制限ルール)にあります。

### 本文サイズの上限

- `readLimitedBody(request, limit)` は本文を読みながら上限を数え、超えたら読み取りを止めて `null` を返します。`Content-Length` の省略や偽りでも上限を超えて読みません。各ルートは `null` を 400（一部は 413）にします。
- 主な上限は次のとおりです。

| 上限 | 対象 | 根拠 |
| --- | --- | --- |
| 256 B | `POST /board-preview-views` | `apps/worker/src/usageEvents/boardPreviewViews.ts:16` |
| 512 B | `POST /funnel-events` | `packages/protocol/src/funnelEvents.ts:171` |
| 1 KiB | 規約同意、退会の各 POST（`privacyInput`） | `apps/worker/src/routes/privacyInput.ts:3` |
| 2 KiB | `POST /visits`、`POST /client-errors` | `packages/protocol/src/visits.ts:7`、`apps/worker/src/usageEvents/clientErrors.ts:8` |
| 4 KiB | ゲスト、レート戦、大会チャット、掲示板の通報と管理、サポーターの各 POST、決済の管理 | `apps/worker/src/routes/guestRoutes.ts:25`、`apps/worker/src/routes/matchmaking.ts:147`、`apps/worker/src/routes/lobbyChatRoutes.ts:64`、`apps/worker/src/routes/paymentAccountRoutes.ts:120`、`apps/worker/src/routes/paymentAdminRoutes.ts:67` |
| 8 KiB | `POST /analytics/registration`（`Content-Length` が超えれば 413） | `apps/worker/src/usageEvents/registrationRoutes.ts:12-15` |
| 32 KiB | 大会の各 POST、お知らせ・フィードバックの管理、`POST /avatar-frames` | `apps/worker/src/routes/tournamentRouteSupport.ts:13-21`、`apps/worker/src/routes/announcementRoutes.ts:109`、`apps/worker/src/routes/feedbackAdminRoutes.ts:53`、`apps/worker/src/routes/avatarFrameRoutes.ts:13` |
| 64 KiB | 掲示板の投稿・返信 | `apps/worker/src/routes/boardInput.ts:37` |
| 1 MiB | Stripe の Webhook（超過は 413） | `apps/worker/src/routes/paymentWebhookRoutes.ts:15-27` |
| 1 MiB + 8 KiB | `POST /account/setup`、`PATCH /account/profile`（画像つき multipart、独自の読み取り関数） | `apps/worker/src/routes/accountProfileInput.ts:6-30` |
| 1 MiB + 64 KiB | `POST /feedback`（画像つき） | `apps/worker/src/routes/feedbackInput.ts:9` |
| 画像上限 + 4 KiB | `POST /account/supporter/profile-header` | `apps/worker/src/routes/profileHeaderInput.ts:12` |

- 上限なしで `c.req.json()` か `c.req.text()` を使うルートがあります。`POST /rooms`、`POST /rooms/:id/players`、`POST /rooms/:id/reports`、`POST /admin/reports/:id/actions`、登録引き継ぎの各 POST、今日のパズルの各 POST、`POST /account/badge-notifications/*`、`POST /account/login-providers/link`、`POST /auth/sign-in/social` です。
- **根拠**: `apps/worker/src/routes/readLimitedBody.ts:1-24`、`apps/worker/src/routes/roomEntryRoutes.ts:31-35`、`apps/worker/src/routes/dailyPuzzleRoutes.ts:67`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: 上限の有無と値がルートごとにばらばらです。Workers 自体の本文上限（プランによる）より小さい上限は上の表だけです。

### エラーの形

- 形はルートの群ごとに違います。共通の型はありません。

| 形 | 使う群 | 根拠 |
| --- | --- | --- |
| `{ error: "<code>" }`（`RoomError`） | ルーム（`/rooms*`、`/admin/reports*`） | `apps/worker/src/routes/roomEntryRoutes.ts:22-24` |
| `{ error, message }` | 登録引き継ぎ、`/account/setup` の登録エラー | `apps/worker/src/routes/registrationRoutes.ts:33-46`、`apps/worker/src/routes/accountRoutes.ts:40-46` |
| `{ code }`、`{ code, message, viewerRef }` | サポーター、プロフィールのヘッダー画像、ログイン方法の連携の衝突 | `apps/worker/src/routes/paymentAccountRoutes.ts:89-100`、`apps/worker/src/routes/profileHeaderRoutes.ts:40-45`、`apps/worker/src/routes/loginProviderRoutes.ts:56-57` |
| 本文なし | 規約同意と退会の 401・403、利用イベントの 400・413、Webhook | `apps/worker/src/routes/deletionRoutes.ts:33-35`、`apps/worker/src/usageEvents/clientErrors.ts:21` |
| `{ message: "<日本語>" }` | 上記以外のほぼすべて | 各ルート |

- 想定外の例外は、ルートの群ごとの `onError` で 503 と日本語の `message` にします（Hono の `route()` は子の `onError` をその子のハンドラーだけに適用します）。`onError` のない群（`matchRoutes`、`publicMatchRoutes`、`roomRoutes` など）は各ハンドラーの try/catch で 500 か 503 を返します。
- **根拠**: `apps/worker/src/routes/tournaments.ts:41-44`、`apps/worker/src/routes/guestRoutes.ts:39-45`、`node_modules/.bun/hono@4.13.10/node_modules/hono/dist/hono-base.js:105-117`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: Web の画面は群ごとの形に合わせて読み分けています。作り直しで形をそろえるなら、Web の読み取りも同時に変えます。

### キャッシュヘッダー

- API の JSON はほぼすべて `Cache-Control: no-store` です。多くのルートは自分でも付けます。
- `tournamentRoutes.use("*", noStore)` は Hono の `route()` で親へ `/*` として展開されます。そのため、`api.route` でそれより後に登録した全ルートの JSON 応答に、既定で `no-store` が付きます（各ハンドラーが `c.header` で上書きしない限り）。コードを読んだ結果で、実際の応答での確認はしていません。
- 例外は次のとおりです。
  - `GET /avatars/:id` のプリセット画像: 成功時 `public, max-age=3600`。
  - `GET /daily/:n/og.png`: `public, max-age=86400`。Cache API にも置きます。
  - 静的資産（`/assets/*` など）: 静的資産の既定のヘッダーのまま。
- 大会の資格復旧（`POST /tournaments/:id/controller`）は `private, no-store` です。
- **根拠**: `apps/worker/src/routes/tournaments.ts:37-44`、`apps/worker/src/worker.ts:61-99`、`apps/worker/src/routes/accountAvatars.ts:20`、`apps/worker/src/dailyPuzzleOgp/serve.ts:43-44`、`apps/worker/src/routes/tournamentsParticipation.ts:62`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: `use("*")` の展開は意図した設計か不明です（未決）。作り直しでは既定の `no-store` を明示の middleware にします。

### CORS

- CORS のヘッダーは返しません。`OPTIONS` の処理もありません。画面・API・WebSocket は同じオリジンです。
- Better Auth の `trustedOrigins` は `APP_ORIGIN` だけです。
- **根拠**: `apps/worker/src/adapters/account/auth.ts:151`、`docs/architecture.md:12`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: Tetra ID を別オリジンに置く場合は、CORS と Cookie の範囲の設計が新しく要ります。

## API の一覧

「O」の列は Origin の一致を求めるかです（○: 求める、△: 条件つき、空欄: 求めない）。行番号はハンドラーの登録位置です。

### 稼働確認

| メソッド | パス | 認証 | O | 用途 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| GET | `/healthz` | 不要 |  | `{ status: "ok" }` を返す | `apps/worker/src/worker.ts:55-59` |

- **根拠**: `packages/protocol/src/healthz.ts:4-5`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: 本番の確認スクリプト（`scripts/checkDeployment.ts`）が使います。

### ルームと対局

| メソッド | パス | 認証 | O | 用途 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| POST | `/rooms` | 不要（名前と `X-Legal-Consent`）／参加者 | △ | ルームを作る。`?snapshot=1` で初期スナップショットも返す | `apps/worker/src/routes/roomRoutes.ts:25` |
| GET | `/rooms` | 不要 |  | 公開ルームの一覧（ゲーム別、`profilePreview=1` でプロフィールの見本つき） | `apps/worker/src/routes/roomRoutes.ts:27` |
| GET | `/rooms/:id` | 不要 |  | ルームのスナップショット（`formationAnalysis`、`stamps`、`eliminatedHands` の任意項目） | `apps/worker/src/routes/roomRoutes.ts:55` |
| GET | `/rooms/:id/rounds/:roundId/analysis-replay` | 不要 |  | 四人将棋の局の解析用棋譜（`instanceId`、`positionRevision`、`cursor`） | `apps/worker/src/routes/roomRoutes.ts:77` |
| GET | `/rooms/:id/rounds/:roundId/replay` | 不要 |  | 進行中ルームの将棋系の棋譜ページ | `apps/worker/src/routes/roomRoutes.ts:104` |
| POST | `/rooms/:id/players` | 不要（名前と `X-Legal-Consent`）／参加者 | △ | ルームに入る。参加資格を発行する | `apps/worker/src/routes/roomRoutes.ts:129` |
| GET | `/rooms/:id/me` | 参加資格 |  | 自分の参加資格の役割を確かめる | `apps/worker/src/routes/roomRoutes.ts:131` |
| POST | `/rooms/:id/leave` | 参加資格 |  | 退室（204） | `apps/worker/src/routes/roomRoutes.ts:133` |
| GET | `/rooms/:id/ws` | 不要（接続後に `room.auth`） |  | WebSocket へ昇格。DO の `fetch` へ渡す | `apps/worker/src/routes/roomRoutes.ts:135` |
| POST | `/rooms/:id/viewers` | 不要 |  | 観戦者用の通報トークンを発行（201） | `apps/worker/src/routes/roomRoutes.ts:152` |
| POST | `/rooms/:id/reports` | 参加資格（観戦用トークン可） |  | ルームの発言を通報 | `apps/worker/src/routes/roomReportRoutes.ts:19` |
| GET | `/admin/reports` | モデレーター |  | ルームの発言の通報の一覧 | `apps/worker/src/routes/roomReportRoutes.ts:20` |
| POST | `/admin/reports/:id/actions` | モデレーター |  | 通報の処理（削除・ミュート等） | `apps/worker/src/routes/roomReportRoutes.ts:21` |
| POST | `/admin/rooms/:code/room-name/clear` | 管理者 | ○ | ルーム名を消す | `apps/worker/src/routes/roomAdminRoutes.ts:11` |

- 参加資格の原文はブラウザの `sessionStorage` に置き、ヘッダーで送ります。ルーム番号は 5 桁の数字です。
- ルーム番号の不一致の世代（`instanceId`）は 410 `room_changed` です。
- **根拠**: `packages/protocol/src/rooms.ts:1044-1187`、`packages/protocol/src/rooms.ts:1358-1377`、`apps/worker/src/routes/roomEntryRoutes.ts:151-201`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 発言の通報の管理は、ほかの管理 API と違い管理者セッションではなく `MODERATOR_TOKEN` で守ります。振る舞いは [play.md](play.md)、[community.md](community.md)。

### 総合ロビーとレート戦

| メソッド | パス | 認証 | O | 用途 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| GET | `/lobby/game-ratings` | 不要（登録者なら自分の要約） |  | レート戦の有効状態と本人のレート要約 | `apps/worker/src/routes/generalLobbyRoutes.ts:29` |
| GET | `/lobby/rooms` | 不要 |  | 総合ロビーのルーム一覧（`view=cards` で絞り込み） | `apps/worker/src/routes/generalLobbyRoutes.ts:50` |
| GET | `/lobby/matches` | 不要 |  | 総合ロビーの最近の公開対局（最大 20 件） | `apps/worker/src/routes/generalLobbyRoutes.ts:62` |
| GET | `/matchmaking/:game` | 不要（本人なら待機状態） |  | 待機列の状態。`waitingCount=1`、`estimate=1`、`previousMatch=1` | `apps/worker/src/routes/matchmaking.ts:53` |
| GET | `/matchmaking/:game/rating` | 登録者 |  | 本人のレート要約 | `apps/worker/src/routes/matchmaking.ts:80` |
| GET | `/matchmaking/:game/results/:matchId` | 登録者 |  | 本人の対局のレート結果 | `apps/worker/src/routes/matchmaking.ts:89` |
| POST | `/matchmaking/:game/join` | 登録者（`four-reversi` の `rated=1` なしはゲスト可） | ○ | 待機列に入る | `apps/worker/src/routes/matchmaking.ts:130-131` |
| POST | `/matchmaking/:game/heartbeat` | 同上 | ○ | 待機の継続 | `apps/worker/src/routes/matchmaking.ts:130-131` |
| POST | `/matchmaking/:game/cancel` | 同上 | ○ | 待機の取消 | `apps/worker/src/routes/matchmaking.ts:130-131` |
| POST | `/matchmaking/:game/takeover` | 同上 | ○ | 別タブへの操作元の引き継ぎ | `apps/worker/src/routes/matchmaking.ts:130-131` |

- `:game` は `four-reversi`、`four-shogi`、`shogi`、`reversi` です。`four-reversi` で `rated=1` がないと旧カジュアル列（`matchmakingRules.key`）を使います。
- **根拠**: `apps/worker/src/routes/matchmaking.ts:22-24`、`packages/protocol/src/matchmaking.ts:3-45`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 旧カジュアル列の API が残っています。Web から使われているかは未確認です。振る舞いは [play.md](play.md)。

### 大会

| メソッド | パス | 認証 | O | 用途 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| GET | `/tournaments` | 不要 |  | 大会の一覧（ゲーム別、カーソル） | `apps/worker/src/routes/tournaments.ts:64` |
| GET | `/tournaments/lobby` | 不要 |  | ロビー用の開催中・次回の大会。終了後の確定が遅れていれば DO に復旧を頼む | `apps/worker/src/routes/tournaments.ts:83` |
| GET | `/tournaments/:id` | 不要 |  | 大会の詳細と順位表の先頭、次の大会 | `apps/worker/src/routes/tournaments.ts:116` |
| GET | `/tournaments/:id/standings` | 不要 |  | 順位表のページ | `apps/worker/src/routes/tournaments.ts:138` |
| GET | `/tournaments/:id/participation` | 参加者 |  | 本人の参加状態（`X-Tournament-Controller`） | `apps/worker/src/routes/tournamentsParticipation.ts:34` |
| POST | `/tournaments/:id/entries` | 参加者 + `X-Legal-Consent` | ○ | エントリー | `apps/worker/src/routes/tournamentsParticipation.ts:50` |
| POST | `/tournaments/:id/queue` | 同上 | ○ | 対局待ちに入る | `apps/worker/src/routes/tournamentsParticipation.ts:93` |
| PATCH | `/tournaments/:id/queue` | 参加者 | ○ | 待ちの継続 | `apps/worker/src/routes/tournamentsParticipation.ts:113-114` |
| DELETE | `/tournaments/:id/queue` | 参加者 | ○ | 待ちの取消 | `apps/worker/src/routes/tournamentsParticipation.ts:113-114` |
| POST | `/tournaments/:id/controller` | 参加者 + `X-Legal-Consent` | ○ | 操作元の引き継ぎと参加資格の復旧 | `apps/worker/src/routes/tournamentsParticipation.ts:61` |
| POST | `/tournaments/:id/confirmation` | 参加者 + `X-Legal-Consent` | ○ | 組み合わせの確認 | `apps/worker/src/routes/tournamentsParticipation.ts:77` |
| GET | `/tournaments/:id/chat` | 不要 |  | 大会チャットのページ | `apps/worker/src/routes/lobbyChatRoutes.ts:72` |
| POST | `/tournaments/:id/chat` | 参加者 | ○ | 大会チャットへ投稿 | `apps/worker/src/routes/lobbyChatRoutes.ts:101` |
| POST | `/tournaments/:id/chat/reports` | ゲスト可 | ○ | 大会チャットの発言を通報 | `apps/worker/src/routes/lobbyChatRoutes.ts:143` |
| GET | `/admin/tournaments` | 管理者 |  | 管理用の大会一覧 | `apps/worker/src/routes/tournamentsAdmin.ts:35` |
| POST | `/admin/tournaments` | 管理者 | ○ | 下書きを作る | `apps/worker/src/routes/tournamentsAdmin.ts:41` |
| GET | `/admin/tournaments/:key` | 管理者 |  | 大会の管理情報 | `apps/worker/src/routes/tournamentsAdmin.ts:48` |
| PATCH | `/admin/tournaments/:key` | 管理者 | ○ | 下書きを更新 | `apps/worker/src/routes/tournamentsAdmin.ts:52` |
| POST | `/admin/tournaments/:key/publish` | 管理者 | ○ | 公開（DO 経由） | `apps/worker/src/routes/tournamentsAdmin.ts:74` |
| GET | `/admin/tournaments/:key/entries` | 管理者 |  | エントリー者と DO の参加状態 | `apps/worker/src/routes/tournamentsAdmin.ts:91` |
| GET | `/admin/lobby-chat` | 管理者 |  | 大会チャットの管理一覧 | `apps/worker/src/routes/lobbyChatRoutes.ts:159` |
| POST | `/admin/lobby-chat` | 管理者 | ○ | 大会チャットの管理操作 | `apps/worker/src/routes/lobbyChatRoutes.ts:168` |

- `/tournaments/:id/*` は公開済みの大会だけを通します。非公開や不正な番号は 404 です。Cookie のないチャットの GET だけは、公開の確認をチャットの読み取りと同じ batch で行います。
- **根拠**: `apps/worker/src/routes/tournaments.ts:99-114`、`apps/worker/src/routes/lobbyChatQuery.ts:17-23`、`apps/worker/src/routes/tournamentsParticipation.ts:1-17`、`apps/worker/src/routes/tournamentsAdmin.ts:17-34`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 振る舞いは [play.md](play.md)、[community.md](community.md)。

### 掲示板・お知らせ・通知

| メソッド | パス | 認証 | O | 用途 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| GET | `/games/:gameId/posts` | 不要 |  | ゲーム別の掲示板のタイムライン | `apps/worker/src/routes/boardRoutes.ts:96` |
| GET | `/posts` | 不要 |  | 全体のタイムライン | `apps/worker/src/routes/boardRoutes.ts:101` |
| GET | `/posts/:id` | 不要 |  | 投稿の詳細 | `apps/worker/src/routes/boardRoutes.ts:103` |
| GET | `/posts/:id/replies` | 不要 |  | 返信の一覧 | `apps/worker/src/routes/boardRoutes.ts:125` |
| POST | `/games/:gameId/posts` | 登録者（初回設定済み） | ○ | 投稿 | `apps/worker/src/routes/boardRoutes.ts:222` |
| POST | `/posts/:id/replies` | 登録者（初回設定済み） | ○ | 返信 | `apps/worker/src/routes/boardRoutes.ts:227` |
| POST | `/posts/:id/reports` | ゲスト可 | ○ | 通報 | `apps/worker/src/routes/boardRoutes.ts:232` |
| DELETE | `/posts/:id` | ゲスト可（本人の投稿） | ○ | 自分の投稿を消す | `apps/worker/src/routes/boardRoutes.ts:250` |
| PUT | `/posts/:id/like` | 登録者（初回設定済み） | ○ | いいね | `apps/worker/src/routes/boardRoutes.ts:259` |
| DELETE | `/posts/:id/like` | 登録者（初回設定済み） | ○ | いいねの取消 | `apps/worker/src/routes/boardRoutes.ts:259` |
| GET | `/admin/board` | 管理者 |  | 掲示板の管理一覧 | `apps/worker/src/routes/boardAdminRoutes.ts:23` |
| POST | `/admin/board` | 管理者 | ○ | 掲示板の管理操作 | `apps/worker/src/routes/boardAdminRoutes.ts:28` |
| GET | `/announcements` | 不要 |  | お知らせの一覧 | `apps/worker/src/routes/announcementRoutes.ts:71` |
| GET | `/announcements/lobby` | 不要 |  | ロビー用のお知らせ | `apps/worker/src/routes/announcementRoutes.ts:76` |
| GET | `/announcements/:id` | 不要 |  | お知らせの記事 | `apps/worker/src/routes/announcementRoutes.ts:86` |
| GET | `/admin/announcements` | 管理者 |  | 管理用の一覧 | `apps/worker/src/routes/announcementRoutes.ts:95` |
| GET | `/admin/announcements/:id` | 管理者 |  | 管理用の記事 | `apps/worker/src/routes/announcementRoutes.ts:100` |
| POST | `/admin/announcements` | 管理者 | ○ | 記事を作る | `apps/worker/src/routes/announcementRoutes.ts:117` |
| PATCH | `/admin/announcements/:id` | 管理者 | ○ | 記事を更新 | `apps/worker/src/routes/announcementRoutes.ts:122` |
| GET | `/notifications` | 不要（本人なら既読状態つき） |  | 通知の一覧 | `apps/worker/src/routes/notificationRoutes.ts:56` |
| GET | `/notifications/:id` | 不要 |  | 通知の詳細 | `apps/worker/src/routes/notificationRoutes.ts:68` |
| GET | `/account/notifications/unread` | ゲスト可 |  | 未読の有無 | `apps/worker/src/routes/notificationRoutes.ts:81` |
| POST | `/account/notifications/read` | ゲスト可 | ○ | 既読にする | `apps/worker/src/routes/notificationRoutes.ts:88` |
| POST | `/account/notifications/read-all` | ゲスト可 | ○ | すべて既読にする | `apps/worker/src/routes/notificationRoutes.ts:95` |
| POST | `/account/badge-notifications/claim` | ゲスト可 | ○ | バッジ獲得通知を受け取る | `apps/worker/src/routes/badgeNotificationRoutes.ts:29` |
| POST | `/account/badge-notifications/shown` | ゲスト可 | ○ | 表示済みにする | `apps/worker/src/routes/badgeNotificationRoutes.ts:41-42` |
| POST | `/account/badge-notifications/renew` | ゲスト可 | ○ | 受け取りの延長 | `apps/worker/src/routes/badgeNotificationRoutes.ts:41-42` |
| POST | `/account/badge-notifications/release` | ゲスト可 | ○ | 受け取りの解放 | `apps/worker/src/routes/badgeNotificationRoutes.ts:41-42` |

- 掲示板の GET は Cookie があれば本人の「いいね」状態を返します。`X-Tetraboard-Board-Author-Username: 1` のときだけ投稿者の ID を含めます。`?includeAttachments=1` のときだけ棋譜の添付を含めます。
- **根拠**: `apps/worker/src/routes/boardRoutes.ts:36-46`、`apps/worker/src/routes/boardRoutes.ts:66-77`、`packages/protocol/src/board.ts:24`、`apps/worker/src/routes/announcementRoutes.ts:30-42`、`apps/worker/src/routes/notificationRoutes.ts:24-39`
- **区分**: Tetra 共通候補（通知）と TetraBoard 固有（掲示板）
- **引き継ぎの注意**: 振る舞いは [community.md](community.md)。

### 棋譜・戦績・ランキング・公開プロフィール

| メソッド | パス | 認証 | O | 用途 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| GET | `/account/matches` | ゲスト可 |  | 本人の対局一覧 | `apps/worker/src/routes/matchRoutes.ts:16` |
| GET | `/account/matches/:matchId` | ゲスト可 |  | 本人の対局 | `apps/worker/src/routes/matchRoutes.ts:46` |
| GET | `/account/matches/:matchId/replay` | ゲスト可 |  | 本人の対局の棋譜ページ | `apps/worker/src/routes/matchRoutes.ts:73` |
| GET | `/account/stats` | ゲスト可 |  | 本人の戦績 | `apps/worker/src/routes/statsRoutes.ts:7` |
| GET | `/account/four-shogi/formation-stats` | ゲスト可 |  | 四人将棋の戦型の統計 | `apps/worker/src/routes/formationStatsRoutes.ts:7` |
| GET | `/matches` | 不要 |  | 公開対局の一覧 | `apps/worker/src/routes/publicMatchRoutes.ts:15` |
| GET | `/matches/:matchId` | 不要 |  | 公開対局 | `apps/worker/src/routes/publicMatchRoutes.ts:46` |
| GET | `/matches/:matchId/replay` | 不要 |  | 公開対局の棋譜ページ | `apps/worker/src/routes/publicMatchRoutes.ts:71` |
| GET | `/games/{reversi,shogi,four-reversi,four-shogi}/rankings/rating` | 不要 |  | レートのランキング（4 本） | `apps/worker/src/routes/rankingRoutes.ts:18-19` |
| GET | `/games/<6 ゲーム>/rankings` | 不要 |  | ゲーム別のランキング（6 本） | `apps/worker/src/routes/rankingRoutes.ts:33-35` |
| GET | `/player-profile` | 不要 |  | 公開プロフィール（クエリで指定） | `apps/worker/src/routes/playerProfileRoutes.ts:43` |
| GET | `/players/:profileId/game-ratings` | 不要 |  | 公開プロフィールのレート | `apps/worker/src/routes/playerProfileRoutes.ts:98` |
| GET | `/players/:profileId/tournament-wins` | 不要 |  | 大会の優勝歴 | `apps/worker/src/routes/playerProfileRoutes.ts:61` |
| GET | `/players/:profileId/matches` | 不要 |  | 公開プロフィールの対局一覧 | `apps/worker/src/routes/playerProfileRoutes.ts:133` |
| GET | `/players/:profileId/supporter-badge` | 不要 |  | サポーターバッジの公開状態 | `apps/worker/src/routes/playerProfileRoutes.ts:27` |
| GET | `/players/:profileId/header` | 不要 |  | ヘッダー画像の URL | `apps/worker/src/routes/profileHeaderRoutes.ts:119` |
| GET | `/players/:profileId/header/:generation` | 不要 |  | ヘッダー画像の本体（webp。HEAD 可） | `apps/worker/src/routes/profileHeaderRoutes.ts:136` |
| POST | `/avatar-frames` | 不要 |  | 複数の対象の金枠の有無をまとめて照会 | `apps/worker/src/routes/avatarFrameRoutes.ts:9` |
| GET | `/avatars/:id` | 不要 |  | アバター画像（プリセットは資産、アップロードは R2）。退会者の画像は 404 | `apps/worker/src/routes/accountAvatars.ts:5` |

- 6 ゲームは `four-reversi`、`four-shogi`、`reversi`、`shogi`、`four-gomoku`、`gomoku` です。
- **根拠**: `packages/protocol/src/matches.ts:238-632`、`packages/protocol/src/playerProfiles.ts:127-145`、`packages/protocol/src/rankings.ts:24-92`、`packages/protocol/src/games.ts:2-63`
- **区分**: TetraBoard 固有（棋譜・ランキング）と Tetra 共通候補（UI: アバター、公開プロフィール）
- **引き継ぎの注意**: 振る舞いは [play.md](play.md)、[account-auth.md](account-auth.md)、[premium-puzzle-settings.md](premium-puzzle-settings.md)。

### アカウント・認証・ゲスト

| メソッド | パス | 認証 | O | 用途 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| GET | `/account/session` | 不要 |  | 現在の本人（いなければ `user: null`）。`X-Supporter-Viewer-Ref`、`X-Room-Entry-Session-Ref` を付ける | `apps/worker/src/routes/accountRoutes.ts:47` |
| POST | `/auth/sign-in/social` | 不要 + `X-Legal-Consent`（管理画面のログインは不要） | ○ | Google、Discord、X のログイン開始 | `apps/worker/src/routes/accountAuthRoutes.ts:179-193` |
| POST | `/auth/sign-out` | 登録者（ゲストは 403） | ○ | ログアウト。待機列からも抜ける | `apps/worker/src/routes/accountAuthRoutes.ts:170-193` |
| GET | `/auth/callback/:provider` | 不要（OAuth の state） |  | OAuth のコールバック。ゲスト連携、退会の再認証、同意、登録引き継ぎを完了 | `apps/worker/src/routes/accountAuthRoutes.ts:179-187` |
| POST | `/account/setup` | 登録者（初回設定前） | ○ | 初回のプロフィール設定（multipart） | `apps/worker/src/routes/accountRoutes.ts:87` |
| PATCH | `/account/profile` | 登録者（初回設定後） | ○ | プロフィールの更新（multipart） | `apps/worker/src/routes/accountRoutes.ts:87` |
| GET | `/account/login-providers` | 登録者（`X-Account-Profile-Id`） |  | 連携済みのログイン方法 | `apps/worker/src/routes/loginProviderRoutes.ts:104` |
| POST | `/account/login-providers/link` | 登録者 | ○ | ログイン方法の追加を始める | `apps/worker/src/routes/loginProviderRoutes.ts:113` |
| GET | `/account/login-providers/callback/:provider` | 登録者（state と Cookie） |  | 追加のコールバック。退会の再認証のコールバックも兼ねる。結果は `/account?linkResult=` へ 303 | `apps/worker/src/routes/loginProviderRoutes.ts:173` |
| POST | `/account/guest` | 不要 + `X-Legal-Consent` | ○ | ゲストを作る（既存の未設定ゲストなら名前を更新） | `apps/worker/src/routes/guestRoutes.ts:46` |
| PATCH | `/account/guest/name` | ゲスト | ○ | ゲスト名とプリセットのアイコンを変える | `apps/worker/src/routes/guestRoutes.ts:95` |
| GET | `/account/guest-merge` | 不要（引き継ぎの Cookie） |  | 保留中のゲスト引き継ぎ | `apps/worker/src/routes/guestLinkRoutes.ts:31` |
| POST | `/account/guest-merge` | 引き継ぎの Cookie | ○ | ゲストを登録アカウントへ統合 | `apps/worker/src/routes/guestLinkRoutes.ts:43` |
| DELETE | `/account/guest-merge` | 不要 | ○ | 引き継ぎの取消 | `apps/worker/src/routes/guestLinkRoutes.ts:53` |
| POST | `/rooms/:roomId/registration` | 参加資格 | ○ | 終局後の登録引き継ぎを始める | `apps/worker/src/routes/registrationRoutes.ts:48` |
| GET | `/registrations/:registrationId` | 登録フロー |  | 引き継ぎの状態 | `apps/worker/src/routes/registrationRoutes.ts:65` |
| POST | `/registrations/:registrationId/complete` | 登録フロー | ○ | 引き継ぎを完了 | `apps/worker/src/routes/registrationRoutes.ts:70` |
| POST | `/registrations/:registrationId/cancel` | 登録フロー | ○ | 引き継ぎの中止（`signOut` 可） | `apps/worker/src/routes/registrationRoutes.ts:76` |
| GET | `/account/legal` | ゲスト可 |  | 規約同意の状態 | `apps/worker/src/routes/legalRoutes.ts:16` |
| POST | `/account/legal` | ゲスト可 | ○ | 規約に同意 | `apps/worker/src/routes/legalRoutes.ts:21` |
| POST | `/account/deletion/reauth` | ゲスト可 | ○ | 退会の本人確認を始める | `apps/worker/src/routes/deletionRoutes.ts:32` |
| POST | `/account/deletion/reauth-provider` | 登録者（退会の Cookie） | ○ | 退会のための外部ログインの再認証を始める | `apps/worker/src/routes/deletionRoutes.ts:77` |
| GET | `/account/deletion/confirmation` | ゲスト可 |  | 退会の確認状態 | `apps/worker/src/routes/deletionRoutes.ts:79` |
| POST | `/account/deletion/confirm` | ゲスト可 | ○ | 退会を確定 | `apps/worker/src/routes/deletionRoutes.ts:107` |
| POST | `/account/deletion/status` | 不要（受付番号） | ○ | 退会の処理状態 | `apps/worker/src/routes/deletionRoutes.ts:156` |
| POST | `/account/deletion/cancel` | 不要（退会の Cookie） | ○ | 退会の手続きを取り消す（204） | `apps/worker/src/routes/deletionRoutes.ts:165` |

- `/auth/*` は GET と POST を受けますが、通すのは上の 3 つだけです。ほかは `{ message: "見つかりません。" }` の 404 です。Better Auth の汎用 API は公開しません。X のコールバックは X の設定があるときだけです。
- **根拠**: `apps/worker/src/routes/accountAuthRoutes.ts:51-56`、`apps/worker/src/routes/accountAuthRoutes.ts:155-168`、`apps/worker/src/routes/accountRoutes.ts:35-46`、`apps/worker/src/routes/loginProviderRoutes.ts:27-41`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: 振る舞いは [account-auth.md](account-auth.md)。`/account/*` の middleware（Origin、ログイン、1 分 20 回）は `accountRoutes` の中で `/account/:action` の直前に登録しているので、実際に効くのは `/account/setup` と `/account/profile` だけです（Hono は登録順に処理し、先に応答したルートで止まるため）。

### サポーター（課金）

| メソッド | パス | 認証 | O | 用途 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| GET | `/account/supporter` | ゲスト可（ゲストは常に非会員） |  | 会員資格と期限 | `apps/worker/src/routes/paymentAccountRoutes.ts:62` |
| GET | `/account/supporter/badge-visibility` | 登録者 |  | バッジの公開設定 | `apps/worker/src/routes/paymentAccountRoutes.ts:105` |
| POST | `/account/supporter/badge-visibility` | 登録者 | ○ | バッジの公開設定を変える | `apps/worker/src/routes/paymentAccountRoutes.ts:117` |
| GET | `/account/supporter/avatar-frame` | 登録者 |  | 金枠の設定 | `apps/worker/src/routes/paymentAccountRoutes.ts:131` |
| POST | `/account/supporter/avatar-frame` | 登録者（会員） | ○ | 金枠の設定を変える | `apps/worker/src/routes/paymentAccountRoutes.ts:148` |
| GET | `/account/supporter/offer` | 登録者 |  | 申込の提示内容 | `apps/worker/src/routes/paymentAccountRoutes.ts:175` |
| POST | `/account/supporter/checkout` | 登録者 | ○ | Stripe Checkout の開始 | `apps/worker/src/routes/paymentAccountRoutes.ts:188` |
| GET | `/account/supporter/cancel` | 登録者 |  | 解約の確認内容 | `apps/worker/src/routes/paymentAccountRoutes.ts:207` |
| POST | `/account/supporter/cancel` | 登録者 | ○ | 解約 | `apps/worker/src/routes/paymentAccountRoutes.ts:227` |
| POST | `/account/supporter/portal` | 登録者 | ○ | カード更新の画面を開く | `apps/worker/src/routes/paymentAccountRoutes.ts:268` |
| GET | `/account/supporter/profile-header` | 登録者 |  | ヘッダー画像の状態 | `apps/worker/src/routes/profileHeaderRoutes.ts:65` |
| POST | `/account/supporter/profile-header` | 登録者（会員） | ○ | ヘッダー画像を置き換える | `apps/worker/src/routes/profileHeaderRoutes.ts:74` |
| POST | `/payments/stripe/webhook` | Stripe 署名 |  | Stripe のイベントを受ける | `apps/worker/src/routes/paymentWebhookRoutes.ts:17` |
| POST | `/admin/payments/stripe-account` | 管理者 | ○ | Stripe アカウントの初回記録 | `apps/worker/src/routes/paymentAdminRoutes.ts:82` |
| POST | `/admin/payments/reconcile` | 管理者 | ○ | 全件照合 | `apps/worker/src/routes/paymentAdminRoutes.ts:97` |
| POST | `/admin/payments/pending` | 管理者 | ○ | 照合待ちの一覧 | `apps/worker/src/routes/paymentAdminRoutes.ts:119` |
| POST | `/admin/payments/subscriptions/missing` | 管理者 | ○ | 契約の消失を確定 | `apps/worker/src/routes/paymentAdminRoutes.ts:129` |
| POST | `/admin/payments/checkout/reconcile` | 管理者 | ○ | 申込の照合 | `apps/worker/src/routes/paymentAdminRoutes.ts:151` |
| POST | `/admin/payments/purchase-review` | 管理者 | ○ | 購入の確認の照会 | `apps/worker/src/routes/paymentAdminRoutes.ts:179` |
| POST | `/admin/payments/purchase-review/resolve` | 管理者 | ○ | 購入の確認の解決 | `apps/worker/src/routes/paymentAdminRoutes.ts:187` |
| POST | `/admin/payments/withdrawals` | 管理者 | ○ | 撤回の照会 | `apps/worker/src/routes/paymentAdminRoutes.ts:218` |
| POST | `/admin/payments/withdrawals/resolve` | 管理者 | ○ | 撤回の解決 | `apps/worker/src/routes/paymentAdminRoutes.ts:227` |
| POST | `/admin/payments/withdrawals/reconcile` | 管理者 | ○ | 撤回の照合 | `apps/worker/src/routes/paymentAdminRoutes.ts:243` |

- `/admin/payments/*` はクエリの `after`、`offset`、`subscriptionId`、`accountId` を 400 で拒みます。指定は本文で行います。
- Premium の画面（`/account/supporter`、`/supporter`）は凍結中で 404 ですが、API は登録されたままです（`supporterPagesPublished = false`）。
- **根拠**: `apps/worker/src/routes/paymentAccountRoutes.ts:96-103`、`apps/worker/src/routes/paymentAdminRoutes.ts:49-64`、`packages/protocol/src/supporter.ts:105`、`apps/worker/src/publicAssets.ts:51-52`
- **区分**: Tetra 共通候補（課金）
- **引き継ぎの注意**: 振る舞いは [premium-puzzle-settings.md](premium-puzzle-settings.md)。

### 今日のパズル

| メソッド | パス | 認証 | O | 用途 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| GET | `/daily-puzzles/:number` | 不要（登録者なら記録つき） |  | 今日（`today`）か指定の番号のパズル | `apps/worker/src/routes/dailyPuzzleRoutes.ts:37` |
| POST | `/daily-puzzles/:number/results` | 登録者 | ○ | 結果を保存 | `apps/worker/src/routes/dailyPuzzleRoutes.ts:63` |
| POST | `/daily-puzzles/results/import` | 登録者 | ○ | ブラウザに残した結果を取り込む | `apps/worker/src/routes/dailyPuzzleRoutes.ts:85` |
| GET | `/admin/daily-puzzles/stock` | 管理者 |  | パズルの在庫 | `apps/worker/src/admin/routes.ts:40` |

- `DAILY_PUZZLE_ENABLED` が `"true"` でなければ `/daily-puzzles/*` は 404 です。本番は `false`、開発は `true` です。
- **根拠**: `apps/worker/src/routes/dailyPuzzleRoutes.ts:22-26`、`apps/worker/wrangler.jsonc:78`、`apps/worker/wrangler.jsonc:167`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 振る舞いは [premium-puzzle-settings.md](premium-puzzle-settings.md)。

### フィードバック

| メソッド | パス | 認証 | O | 用途 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| POST | `/feedback` | 不要（`accountRequired` の種類はログインが要る） | ○ | 意見を送る（画像つき可） | `apps/worker/src/routes/feedbackRoutes.ts:41` |
| GET | `/admin/feedback` | 管理者 |  | 一覧 | `apps/worker/src/routes/feedbackAdminRoutes.ts:61` |
| GET | `/admin/feedback/summary` | 管理者 |  | 集計 | `apps/worker/src/routes/feedbackAdminRoutes.ts:75` |
| GET | `/admin/feedback/topics` | 管理者 |  | 話題の一覧 | `apps/worker/src/routes/feedbackAdminRoutes.ts:83` |
| POST | `/admin/feedback/topics` | 管理者 | ○ | 話題を作る | `apps/worker/src/routes/feedbackAdminRoutes.ts:86` |
| PATCH | `/admin/feedback/topics/:id` | 管理者 | ○ | 話題を更新 | `apps/worker/src/routes/feedbackAdminRoutes.ts:93` |
| GET | `/admin/feedback/:id` | 管理者 |  | 1 件の詳細 | `apps/worker/src/routes/feedbackAdminRoutes.ts:110` |
| GET | `/admin/feedback/:id/attachment` | 管理者 |  | 添付画像 | `apps/worker/src/routes/feedbackAdminRoutes.ts:124` |
| PATCH | `/admin/feedback/:id` | 管理者 | ○ | 状態の更新 | `apps/worker/src/routes/feedbackAdminRoutes.ts:135` |
| DELETE | `/admin/feedback/:id` | 管理者 | ○ | 削除 | `apps/worker/src/routes/feedbackAdminRoutes.ts:151` |

- `FEEDBACK_HASH_SECRET` が 32 文字未満なら 503 です（ローカルの HTTP だけ固定の値で動きます）。
- **根拠**: `apps/worker/src/routes/feedbackRoutes.ts:41-60`、`apps/worker/src/routes/feedbackAdminRoutes.ts:34-48`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: 振る舞いは [community.md](community.md)、[admin-analytics.md](admin-analytics.md)。

### 管理画面の共通と計測

| メソッド | パス | 認証 | O | 用途 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| GET | `/admin/session` | 管理者 |  | 管理者の名前と ID | `apps/worker/src/admin/routes.ts:31` |
| GET | `/admin/kpi` | 管理者 |  | KPI（期間は最大 92 日） | `apps/worker/src/admin/routes.ts:35` |
| GET | `/admin/users` | 管理者 |  | ユーザー一覧 | `apps/worker/src/admin/routes.ts:45` |
| POST | `/visits` | 不要 | ○ | 画面の訪問を記録（204） | `apps/worker/src/usageEvents/visit.ts:28` |
| POST | `/funnel-events` | 不要 | ○ | 導線のイベント（204） | `apps/worker/src/usageEvents/funnelEvents.ts:12` |
| POST | `/client-errors` | 不要 | ○ | 画面のエラー（204） | `apps/worker/src/usageEvents/clientErrors.ts:16` |
| POST | `/board-preview-views` | 不要 | ○ | 掲示板の見本の表示（204） | `apps/worker/src/usageEvents/boardPreviewViews.ts:12` |
| POST | `/analytics/registration` | 不要 | ○ | 登録の導線（204） | `apps/worker/src/usageEvents/registrationRoutes.ts:8` |

- **根拠**: `apps/worker/src/admin/routes.ts:15-30`、`packages/protocol/src/admin.ts:10-47`
- **区分**: Tetra 共通候補（計測・運営）
- **引き継ぎの注意**: 振る舞いは [admin-analytics.md](admin-analytics.md)。

### 数の確認

- ハンドラーの登録箇所は `routes/`、`admin/`、`usageEvents/` に 154、`worker.ts` に 1 です（`grep` で数えました）。ループと複数メソッドの展開（レート戦 +3、バッジ通知 +2、ランキング +8、大会の待ち +1、いいね +1、`/auth/*` +2、`/account/:action` +1）を足し、上の表は **173 本**（メソッドとパスの組）です。
- 内訳は、稼働確認 1、ルームと対局 14、総合ロビーとレート戦 10、大会 22、掲示板・お知らせ・通知 28、棋譜ほか 27（表は 19 行。ランキングの 2 行が 10 本）、アカウントほか 26、サポーター 23、今日のパズル 4、フィードバック 10、管理と計測 8 です。
- **根拠**: `apps/worker/src/worker.ts:61-99`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 表の「棋譜ほか」の 2 行（ランキング）はそれぞれ 4 本と 6 本をまとめています。

## HTML・画像・転送のパス

`/api` 以外のパスは `servePublicAssets` などで処理します。GET と HEAD だけを受け、ほかのメソッドは 405（`Allow: GET, HEAD`）、`Upgrade` つきは 404 です。HTML にはログイン方法の表示（X の有無）のメタ情報と訪問記録の仕組みを足します。

| パス | 返すもの | 索引 | 根拠 |
| --- | --- | --- | --- |
| `/` | 生成済みの総合ロビー（`/index.html`） | 可 | `apps/worker/src/publicAssets.ts:224-227` |
| `/index.html` | `/` へ 308 | ― | `apps/worker/src/publicAssets.ts:223` |
| `/games/<6 ゲーム>`、`/games/four-shogi/rules`、`/how-to-play` | 生成済みのロビー・ルール・利用ガイド。末尾 `/` と `/index.html` は 308 で正規化 | 可 | `apps/worker/src/publicAssets.ts:26-30`、`apps/worker/src/publicAssets.ts:171-191` |
| `/terms`、`/privacy` | 規約の HTML（`no-store`） | 可 | `apps/worker/src/publicAssets.ts:221-222`、`apps/worker/src/routes/legalHtml.ts:41-58` |
| `/posts`、`/games/<ゲーム>/posts` | 掲示板の画面（`app.html`） | 不可 | `apps/worker/src/publicAssets.ts:214-217` |
| `/posts/:番号` | 投稿の詳細。メタ情報を書き換え、公開できる投稿だけ索引可。番号の表記ゆれは 308 | 投稿による | `apps/worker/src/publicAssets.ts:140-149`、`apps/worker/src/boardPages.ts:134-155` |
| `/sitemap-posts.xml` | 掲示板の投稿のサイトマップ（本番だけ。ほかは 404） | ― | `apps/worker/src/publicAssets.ts:219-220`、`apps/worker/src/boardPages.ts:157-179` |
| `/sitemap.xml` | 生成済みのサイトマップに、本番では公開大会を足す | ― | `apps/worker/src/tournamentPages.ts:205-233`、`apps/web/build/renderPublicLobby.tsx:252-263` |
| `/robots.txt` | 生成済み。全許可。索引可の環境では 2 つのサイトマップを示す | ― | `apps/web/build/renderPublicLobby.tsx:251`、`apps/web/build/generatePublicLobbies.ts:59` |
| `/tournaments`、`/tournaments/:id` | 大会の画面。メタ情報を書き換える | 大会による | `apps/worker/src/publicAssets.ts:104-111`、`apps/worker/src/tournamentPages.ts:182-203` |
| `/daily`、`/daily/:n` | 今日のパズルの画面。有効時はメタ情報を書き換える | 不可 | `apps/worker/src/publicAssets.ts:94-103`、`apps/worker/src/dailyPuzzleOgp/html.ts:10` |
| `/daily/:n/og.png` | 共有用画像（PNG、1 日キャッシュ）。無効時や不正な番号は 404 | ― | `apps/worker/src/publicAssets.ts:151-169`、`apps/worker/src/dailyPuzzleOgp/serve.ts:22-78` |
| `/matches/:id` | 公開棋譜の共有用メタ情報つき画面 | 不可 | `apps/worker/src/publicAssets.ts:112`、`apps/worker/src/matchSharing/html.ts:7` |
| `/rooms/:id` | ルームの共有用メタ情報つき画面 | 不可 | `apps/worker/src/publicAssets.ts:113`、`apps/worker/src/roomShareHtml.ts:36` |
| SPA の画面（`/login`、`/account`、`/account/setup`、`/account/settings`、`/account/deletion`、`/account/matches/:id`、`/feedback`、`/updates`、`/updates/:id`、練習、`/players/:id`、`/users/@id`、`/games/four-reversi/matchmaking`、`/games/shogi/matchmaking`） | `app.html` | 不可 | `apps/worker/src/publicAssets.ts:43-68`、`apps/worker/src/publicAssets.ts:115-117` |
| `/admin`、`/admin/*` | 管理画面の SPA。管理者でなければ 302 でログインへ。Google 以外は `/login?destination=admin&reauth=google` | 不可（`noindex, nofollow`、`no-store`） | `apps/worker/src/worker.ts:122-147` |
| `/profile` | `/account` へ 302 | ― | `apps/worker/src/worker.ts:148-149` |
| `/games/game-*`、`/guest/name` | `/games/four-reversi` へ 302 | ― | `apps/worker/src/worker.ts:150-154` |
| `/lobby/chat`、`/lobby/chat/reports` | 404（旧チャット） | ― | `apps/worker/src/worker.ts:118-121` |
| `/assets/*`、`/four-shogi/formations/*`、`/favicon.ico`、`/apple-touch-icon.png` | 静的資産 | ― | `apps/worker/src/publicAssets.ts:231-243` |
| 上記以外 | `/404.html` を 404、`no-store`、`noindex, follow` で返す | 不可 | `apps/worker/src/publicAssets.ts:70-84` |

- パスは先に `decodeURIComponent`、`\` を `/` へ、連続する `/` を 1 つにして正規化します。正規化できない値は 404 です。
- **根拠**: `apps/worker/src/publicAssetPath.ts:1-10`、`apps/worker/src/publicAssets.ts:120-133`、`apps/worker/src/publicAssets.ts:193-211`
- **区分**: TetraBoard 固有（Tetra 共通候補: 運営の 404・robots・管理画面の門番）
- **引き継ぎの注意**: SEO と共有メタ情報の詳細は [seo-brand-legal.md](seo-brand-legal.md)、画面の一覧は [screens.md](screens.md) に任せます。SvelteKit で作り直す場合も、正規 URL の 308、索引の可否、`/admin` の門番を同じに保ちます。

## 食い違い・未決・見直し候補

### docs と実装の食い違い

- `docs/architecture.md:12` は「画面は SPA フォールバックを使い、`/api` と `/api/*` は Worker を先に実行する」と書きます。実装は全パスで Worker が先に動き（`run_worker_first: true`）、静的資産の SPA フォールバックは使いません（`not_found_handling: "none"`）。SPA の振り分けは Worker の `isSpaPath` です（`apps/worker/wrangler.jsonc:111-117`、`apps/worker/src/publicAssets.ts:43-68`）。
- `docs/architecture.md:195` は OAuth を「Google・Discord」と書きます。実装は X（twitter）も受けます（`apps/worker/src/routes/accountAuthRoutes.ts:51-55`、`apps/worker/src/routes/accountAuthRoutes.ts:183-186`）。

### 未決

- `/api` なしの API の登録を残すか（`apps/worker/src/worker.ts:101-102`）。
- 発言の通報の管理を `MODERATOR_TOKEN` のまま残すか、管理者セッションにそろえるか（`apps/worker/src/routes/roomReportRoutes.ts:70-95`）。
- 旧カジュアルの四人リバーシ待機列（`rated=1` なし）を残すか（`apps/worker/src/routes/matchmaking.ts:56`、`apps/worker/src/routes/matchmaking.ts:137`）。Web からの利用は未確認です。
- 凍結中の Premium の API を作り直しへ持っていくか（`packages/protocol/src/supporter.ts:105`）。

### 見直し候補

- `tournamentRoutes.use("*", noStore)` が親へ展開され、後に登録した全ルートへ既定の `no-store` が付きます。ほかの群でも `registrationRoutes.use("*")`、`accountRoutes.use("*")` が同じく全体に展開されます（`apps/worker/src/routes/tournaments.ts:41-42`、`apps/worker/src/routes/registrationRoutes.ts:19-32`、`apps/worker/src/routes/accountRoutes.ts:35-39`）。意図が読み取れないので、明示の共通 middleware にします。
- 本文サイズの上限がないルートが残っています（`apps/worker/src/routes/roomEntryRoutes.ts:31-35`、`apps/worker/src/routes/dailyPuzzleRoutes.ts:67`、`apps/worker/src/routes/badgeNotificationRoutes.ts:30`、`apps/worker/src/routes/loginProviderRoutes.ts:117`）。
- Origin の検査、エラーの形、`no-store` の付与が各ルートに重複し、形もばらばらです（`apps/worker/src/routes/legalRoutes.ts:22`、`apps/worker/src/routes/paymentAccountRoutes.ts:98-99`、`apps/worker/src/routes/roomEntryRoutes.ts:22-24`）。
- `accountRoutes` の `/account/*` middleware は登録順のため `/account/setup` と `/account/profile` にしか効きません。名前から全 `/account/*` を守るように読めるので、誤解を招きます（`apps/worker/src/routes/accountRoutes.ts:66-85`、`apps/worker/src/worker.ts:81-98`）。
- 大会の確認の `accept` は DO で使われていません（`apps/worker/src/durableObjects/tournamentCoordinator/coordinator.ts:124-134`）。
