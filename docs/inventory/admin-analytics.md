# 管理画面・KPI・計測

管理画面（`/admin`）の認証と画面ごとの機能、管理画面の KPI の計算、Workers Analytics Engine へ送る利用イベントと Cloudflare Web Analytics の実際の動きをまとめます。掲示板・大会チャット・フィードバック・お知らせ・大会の運営の細部は、各担当の文書に任せます。

## 管理画面

### 管理者の認証

- 管理者は、サーバーの秘密 `ADMIN_ACCOUNT_IDS`（内部 `user.id` の JSON 配列）で決めます。配列でない、空、33 件以上、空文字・200 文字超・前後に空白のある要素を含む場合は「設定なし」として扱います。重複は除きます。
- 判定の順は次のとおりです。設定なしは 503「管理者の設定がありません。」、未ログインは 401「ログインしてください。」、一覧にない本人は 403「管理画面を利用する権限がありません。」です。セッションの `loginProvider` が `google` でなければ 403 とコード `google_reauth_required`（「管理画面にはGoogleでログインしてください。」）を返します。例外は 503「ログイン状態を確認できません。時間をおいて再試行してください。」です。
- `/admin` と `/admin/*` の HTML とアセットも Worker が同じ判定で守ります。401 と Google の再ログインが必要な場合（アセットを除く）は 302 で `/login?destination=admin` か `/login?destination=admin&reauth=google` へ送ります。そのほかの失敗は判定のメッセージを平文で返します。成功時は `/admin/assets/*` 以外のパスに `/admin/index.html` を返し、`Cache-Control: no-store` と `X-Robots-Tag: noindex, nofollow` を付けます。
- 管理 API はすべて `no-store` です。書き込みは `Origin` が `APP_ORIGIN` と一致しないと 403「操作元を確認できません。」です（決済の管理 API は GET を含む全メソッドで確かめます）。
- 管理画面は `GET /api/admin/session` で本人の `name` と `username` を取り、取れなければ「TetraBoard 管理画面」のカードに理由と「Googleでログイン」（401 と再ログイン時）か「再試行」を出します。管理 API が 401・403 を返すと、画面全体に `tetraboard:admin-access-denied` イベントを流します。
- `ADMIN_ACCOUNT_IDS` は、フィードバックの「運営・テスト投稿」の判定にも使います。KPI のテスト除外には使いません（[下の「テストの除外」](#テストの除外)）。
- Google でのログインと連携の扱いは [account-auth.md](account-auth.md) にあります。
- **根拠**: `apps/worker/src/admin/auth.ts:4`、`apps/worker/src/admin/auth.ts:24`、`apps/worker/src/worker.ts:122`、`apps/worker/src/admin/routes.ts:18`、`apps/admin/src/AdminApp.tsx:40`、`apps/admin/src/api.ts:4`、`packages/protocol/src/admin.ts:5`、`apps/worker/src/routes/feedbackRoutes.ts:82`
- **区分**: Tetra 共通候補（運営・認証）
- **引き継ぎの注意**: Tetra ID へ移るときは、内部 ID の一覧と「Google で発行したセッションだけ」という二重の条件をどう置き換えるかを決める必要があります。ADR 0005 の Cloudflare Access 案は採られていません（下の「食い違い」）。

### 画面の一覧

管理画面は `apps/admin` の React アプリで、`/admin` 以下にあります。`/admin` は `/admin/kpi` へ移り、未知のパスは `/admin` へ戻ります。PC は左のメニュー（「分析」「運営」）、狭い画面は画面選択欄です。

| 画面 | パス | できること | 使う API |
| --- | --- | --- | --- |
| KPI | `/admin/kpi` | 期間を選んで KPI を見る。デイリーパズルの残り日数を見る（下の「KPI の画面」） | `GET /api/admin/kpi`、`GET /api/admin/daily-puzzles/stock` |
| ユーザー | `/admin/users` | 「連携済み」「未連携」のタブで、アカウント作成日の新しい順に 50 件ずつ、アイコン・名前・表示用 ID・作成日・最終ログイン日（日本時間）・公開プロフィールへのリンクを見る。退会受付済みと統合済みの元ゲストは除く | `GET /api/admin/users` |
| ルーム | `/admin/rooms` | 5 桁の部屋番号を入れてルーム名を消す | `POST /api/admin/rooms/:code/room-name/clear` |
| 大会チャット | `/admin/lobby-chat` | 全体と大会ごとの投稿受付の停止・再開、投稿の削除、利用者の投稿停止と解除、7 日以内の通報の対応済み化、旧総合ロビーの通報の確認 | `GET`・`POST /api/admin/lobby-chat` |
| 掲示板 | `/admin/board` | 投稿受付の停止・再開、ID か URL での投稿削除と投稿者の投稿停止、7 日以内の通報の確認と対応済み化、投稿停止中のアカウントの解除 | `GET`・`POST /api/admin/board` |
| フィードバック | `/admin/feedback`、`/admin/feedback/:id` | 一覧の絞り込み、詳細と添付画像の確認、対応状況・優先度・テーマ・運営メモの更新、削除、テーマの管理、過去 180 日のテーマ別集計と確認速度 | `/api/admin/feedback` 以下 |
| お知らせ | `/admin/announcements`、`/new`、`/:id` | 記事の一覧（50 件ずつ）、作成と編集、公開状態とロビー掲載先の設定。削除はない | `/api/admin/announcements` 以下 |
| 大会 | `/admin/tournaments`、`/new`、`/:key` | 大会の一覧（50 件ずつ）、下書きの作成と編集、プレビュー、公開、エントリー者の検索 | `/api/admin/tournaments` 以下 |

- 画面のない管理 API があります。決済の照合と退会時の返金確認の `POST /api/admin/payments/*`（`stripe-account`、`reconcile`、`pending`、`subscriptions/missing`、`checkout/reconcile`、`purchase-review`、`purchase-review/resolve`、`withdrawals`、`withdrawals/resolve`、`withdrawals/reconcile`）は、運営者が同一 Origin から直接呼びます（[premium-puzzle-settings.md](premium-puzzle-settings.md)）。
- 各画面の仕様の細部は、掲示板と大会チャットが [community.md](community.md)、フィードバックとお知らせが [community.md](community.md)、大会が [play.md](play.md)、ユーザー一覧の最終ログイン日時が [account-auth.md](account-auth.md) にあります。
- **根拠**: `apps/admin/src/AdminApp.tsx:79`、`apps/admin/src/AdminNavigation.tsx:30`、`apps/worker/src/admin/users.ts:61`、`apps/worker/src/admin/accountTimestamps.ts:15`、`packages/protocol/src/admin.ts:15`、`apps/admin/src/Rooms.tsx:23`、`apps/worker/src/routes/roomAdminRoutes.ts:11`、`apps/worker/src/routes/lobbyChatRoutes.ts:52`、`apps/worker/src/routes/boardAdminRoutes.ts:8`、`apps/worker/src/routes/feedbackAdminRoutes.ts:47`、`apps/worker/src/routes/announcementRoutes.ts:95`、`apps/worker/src/routes/tournamentsAdmin.ts:34`、`apps/worker/src/routes/paymentAdminRoutes.ts:49`、`README.md:588`
- **区分**: Tetra 共通候補（運営）。大会・ルーム・掲示板の運営の中身は TetraBoard 固有
- **引き継ぎの注意**: 決済の管理 API には画面がなく、手順書（`docs/runbooks/deploy.md:376`、`docs/runbooks/privacy.md:31`）に頼っています。

### KPI の画面

- 期間は日本時間の日付で、開始日と終了日を含めて 1〜92 日です。初期値は「直近 30 日」です。ボタンは「直近 7 日」「直近 30 日」「今月」「先月」です。範囲外は「期間は開始日と終了日を含めて92日以内にしてください。」、逆順は「開始日は終了日以前の日付を選択してください。」です。API も 92 日を超えると 400「期間の指定が正しくありません（最大92日）。」です。
- カードは「対局開始率」「対局開始率（ローカルCPUを含む）」「訪問ブラウザ数」「対局完了率」「完了対局数」「対局者数」「対人戦の割合」「7 日以内の再対局率」「新規登録数」です。割合は実数（分子／分母）も出します。
- 表は「週次アクティブプレイヤー（12 週）」「流入元ごと」「登録の段階ごと」「マッチングの段階ごと」「ローカルCPU対局（日別）」（ゲーム・モード・入口・CPU レベルで絞り込み）「大会への導線」「入口ごとの大会エントリー」です。
- イベント由来の値が取れないときは、その欄に「利用状況イベントを取得できません。時間をおいて再試行してください。」を出し、業務のテーブル由来の値だけを出します。ローカル CPU 対局と大会への導線は、取れないときに個別の文言を出します。
- 間引きの表示は、API がいつも `sampling: "unknown"` を返すため、常に「間引きの有無は確認できません」です。
- デイリーパズルが有効なら「デイリーパズルの残り N 日（最後は 日付）」を出し、7 日未満は警告の色にします（[premium-puzzle-settings.md](premium-puzzle-settings.md)）。
- 訪問数・ページビュー・表示速度は出さず、「Cloudflare のダッシュボードを開く」へのリンクで Web Analytics を見る案内だけです。
- **根拠**: `apps/admin/src/Kpi.tsx:31`、`apps/admin/src/Kpi.tsx:56`、`apps/admin/src/Kpi.tsx:484`、`apps/admin/src/Kpi.tsx:497`、`packages/protocol/src/kpi.ts:12`、`apps/worker/src/admin/routes.ts:35`、`apps/worker/src/kpi/report.ts:25`
- **区分**: Tetra 共通候補（計測・運営）。指標の中身は TetraBoard 固有
- **引き継ぎの注意**: 管理画面の登録の段階名に、どこからも送られない `profile_required`（「プロフィール対象」）が残っています（`apps/admin/src/Kpi.tsx:106`）。

## KPI

### KGI と KPI の目標（README）

- KGI は「ユーザーが自力で四人リバーシの対局を最後まで完了し、その一部が 7 日以内にもう一度対局する」です。最低ラインは初回対局完了者 10 人以上、7 日以内の再対局者 3 人以上、完了対局 30 局以上です。
- 1 か月目の KPI の目標は、訪問者 30 人、訪問からの対局開始 40% 以上、開始した対局の完了率 70% 以上、初回対局完了者の 7 日以内の再対局率 20% 以上、完了対局 30 局以上、「また遊びたい」の回答 70% 以上、重大障害が最終検証時に 0 件です。
- 管理画面は目標値を表示しません。ゲーム別（四人リバーシだけ）の値、「また遊びたい」の割合、重大障害の数は計算していません。
- **根拠**: `README.md:720`、`README.md:736`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: MVP 期の目標です。今の KPI の画面とは対応していません（下の「未決」）。

### 実際に計算している指標

`GET /api/admin/kpi?from=YYYY-MM-DD&to=YYYY-MM-DD` が返します。期間は日本時間の `from` 0 時から `to` の翌日 0 時までの半開区間です。

| 指標（応答の名前） | 計算 | データ源 |
| --- | --- | --- |
| 訪問ブラウザ数（`events.visitingBrowsers`） | 期間内の `visit_started` のブラウザ ID の異なり数 | Analytics Engine |
| 対局開始率（`events.matchStartRate`） | 訪問ブラウザのうち、期間内の `match_participant` に同じブラウザ ID があるものの割合。テストの対局は除く | Analytics Engine |
| 対局開始率（ローカル CPU を含む）（`matchStartRateIncludingLocalCpu`） | 訪問ブラウザのうち、上の参加か、期間内の有効な `local_cpu_match_started` があるものの割合 | Analytics Engine |
| 対局完了率（`matchCompletionRate`） | 期間内に `match_started` した局のうち、`match_ended` の結果が `completed` の割合。終了は期間末か現在のどちらか遅いほうまで探す | Analytics Engine |
| 対人戦の割合（`humanMatchRate`） | 期間内に開始した局のうち、CPU の数（`double2`）が 0 の割合 | Analytics Engine |
| 新規登録数（`newRegistrations`） | 期間内の `registration` で段階が `registered` のアカウント ID の異なり数 | Analytics Engine |
| 流入元ごと（`acquisition`） | 参照元の分類・`utm_source`・`utm_medium`・`utm_campaign`・端末の組ごとの訪問ブラウザ数と、そのうち対局へ参加したブラウザ数 | Analytics Engine |
| 登録の段階ごと（`registration`） | 入口と段階の組ごとの手続き ID の異なり数（下の「登録の手続きの対応づけ」） | Analytics Engine |
| マッチングの段階ごと（`matchmaking`） | 段階ごとのイベント数と、`double1`（待ち時間）の中央値と 90 パーセンタイル | Analytics Engine |
| ローカル CPU 対局（`localCpuMatches`） | 日本時間の開始日ごと、ゲーム・モード・入口・CPU レベルごとの開始数と完了数。完了した局の手数と時間の中央値 | Analytics Engine |
| 大会への導線（`tournamentCta`） | 置き場所ごとの表示ブラウザ数、押したブラウザ数と割合、7 日以内の再対局率（押した／表示だけ）、入口ごとのエントリーのイベント数 | Analytics Engine |
| 完了対局数（`completedMatches`） | `matches.ended_at_ms` が期間内の局の数。参加アカウントがいて、その全員がテストの局は除く | D1 |
| 対局者数（`players`） | 期間内に終わった局に参加したアカウントの異なり数。テストと退会済みを除く | D1 |
| 週次アクティブプレイヤー（`weeklyActivePlayers`） | 終了日を含む週から 12 週、日本時間の月曜 0 時区切りで、終わった局に参加したアカウント数と、そのうち `isAnonymous` が 1 でないもの。テストと退会済みを除く。週の終わりが現在より後なら `partial` | D1 |
| 7 日以内の再対局率（`replayWithin7Days`） | 全期間で初めて完了した時刻が期間内のアカウントについて、その日本時間の翌日 0 時から 7 日以内に別の完了があるかの割合。観測が終わっていないものは `observing` に数えて分母から除く | D1 |

- 対局開始率・登録・マッチングなどの数は `COUNT(*)` のままで、`_sample_interval` で補正していません。
- 待ち時間の中央値は、件数が偶数なら中央の 2 つの平均です。90 パーセンタイルは順位 `ceil(0.9×件数)` の値です。
- 大会への導線の「押したブラウザ」は、同じ置き場所で期間内に表示したブラウザに限ります。再対局の起点は、ブラウザと置き場所ごとの期間内の最初の表示です。再対局として数えるのは、ブラウザ ID 付きの `match_participant` で、その局が完了し、テストでないものです。参加の時刻（対局の開始時刻）で 7 日の範囲に入るかを見ます。練習対局は数えません。
- ローカル CPU 対局は、ブラウザ ID と局 ID の組で開始と終了を対応づけます。同じ組の開始が重なれば最初の 1 件だけを数えます。完了は期間末か現在のどちらか遅いほうまで探し、開始日に数えます。ゲーム・モード・入口・CPU レベルが不正な開始は数えません。
- ローカル CPU 対局と大会への導線の取得に失敗しても、ほかの値は返します。イベント全体が取れないと `events` と `newRegistrations` は `null` です。
- **根拠**: `apps/worker/src/kpi/period.ts:16`、`apps/worker/src/kpi/events.ts:25`、`apps/worker/src/kpi/calculations.ts:247`、`apps/worker/src/kpi/calculations.ts:11`、`apps/worker/src/kpi/localCpuMatches.ts:44`、`apps/worker/src/kpi/tournamentCta.ts:64`、`apps/worker/src/kpi/business.ts:26`、`apps/worker/src/kpi/business.ts:6`、`apps/worker/src/kpi/calculations.ts:32`、`packages/protocol/src/kpi.ts:25`、`packages/protocol/src/kpi.ts:103`
- **区分**: Tetra 共通候補（計測）。対局・マッチング・大会・ローカル CPU の指標は TetraBoard 固有
- **引き継ぎの注意**: 対局開始率と大会への導線の再対局率は、ブラウザ ID 付きの参加だけで数えます。マッチングと大会のルームは参加にブラウザ ID を付けないため、レート戦と大会だけで遊んだブラウザは「対局へ参加した」に入りません（下の「見直し候補」）。

### テストの除外

- アカウントの `user.isTestUser` が真なら、そのアカウントのイベントに `blob2 = '1'` を付けます。コードの中で `isTestUser` を立てる処理はなく、D1 を直接書き換えて設定していると見られます（設定手順は未確認）。
- KPI の集計では、期間内に一度でもテストとして記録されたブラウザ ID とアカウント ID を集めます。ただし「最初の 1 局までの段階」などの画面発のイベント（`funnelEventNames` の 17 種）はこの判定に使いません。集めた ID のイベントと、`blob2 = '1'` のイベントを除きます。
- 対局は、参加者全員がテストのとき `match_started` がテストになります。テストの局の参加と終了は除きます。
- 業務のテーブルの指標は `COALESCE(isTestUser,0)=0` と `deleted_accounts` で除きます。
- **根拠**: `apps/worker/src/kpi/events.ts:9`、`apps/worker/src/kpi/calculations.ts:155`、`apps/worker/src/adapters/room/usage.ts:146`、`packages/protocol/src/funnelEvents.ts:146`、`apps/worker/src/flows/roomEntry.ts:189`
- **区分**: Tetra 共通候補（計測）
- **引き継ぎの注意**: テストの判定は期間内のイベントだけから作ります。期間内にテストの記録がないテストのブラウザは除けません。

### 登録の手続きの対応づけ

- `registration` は、入口（`entry`）と OAuth 開始（`oauth_start`）だけが手続き ID（`blob6`）と入口（`blob8`）を持ちます。
- OAuth の完了 3 種（`oauth_success`、`registered`、`existing_login`）は、同じブラウザ ID の直前 10 分以内でいちばん新しい OAuth 開始の手続きを引き継ぎます。同時刻の開始は「直前」としません。
- プロフィール完了は、同じアカウント ID の直前の OAuth 成功の手続きを引き継ぎます。
- 引き継げないものは入口 `unknown` の手続きにします。同時刻に書かれた成功と登録・既存ログインの組は、同じ手続きにまとめます。
- 取得は期間の 10 分前から行い、数えるのは期間内のイベントだけです。
- **根拠**: `apps/worker/src/kpi/calculations.ts:63`、`apps/worker/src/kpi/calculations.ts:97`、`apps/worker/src/kpi/events.ts:59`
- **区分**: Tetra 共通候補（計測・認証）
- **引き継ぎの注意**: 特になし

### 月次の保存

- 毎時の定期処理（cron `0 * * * *`）の `kpi-monthly` が、日本時間の前月の KPI を計算して D1 の `kpi_monthly(month, metric, value, computed_at_ms)` に保存します。その月の行が 1 つでもあれば何もしません。
- 保存する項目は `visitingBrowsers`、`completedMatches`、`players`、`newRegistrations`、`replayWithin7Days.observing` と、`matchStartRate`・`matchCompletionRate`・`humanMatchRate`・`replayWithin7Days` の `.numerator`・`.denominator`・`.rate`（分母 0 のときは `rate` なし）です。ID は保存しません。
- イベント由来の値が取れない月は例外にして保存せず、次の時間に再試行します。全項目を 1 回の batch で `INSERT OR IGNORE` します。
- ローカル CPU 対局、大会への導線、週次の値は保存しません。保存した値を読む画面と API はありません。
- **根拠**: `apps/worker/src/kpi/monthly.ts:6`、`apps/worker/src/kpi/monthly.ts:28`、`apps/worker/src/kpi/period.ts:40`、`apps/worker/src/scheduledMaintenance.ts:56`、`apps/worker/wrangler.jsonc:67`、`apps/worker/migrations/0058_baseline.sql:331`
- **区分**: Tetra 共通候補（計測）
- **引き継ぎの注意**: 前月が終わった直後に一度だけ計算するため、月末 8 日ほどに初完了したアカウントは再対局率の分母に入らず、そのまま固定されます。テーブルの詳細は [data.md](data.md)、定期処理は [operations.md](operations.md) にあります。

## 計測

### 計測の分担と保存期間

| 何を | どこで | 保存期間（文書の記載） |
| --- | --- | --- |
| 訪問数、ページビュー、参照元、端末、国、表示速度 | Cloudflare Web Analytics（Cookie なし） | 6 か月 |
| 下の「イベント」 | Workers Analytics Engine | 3 か月 |
| 完了した対局、アカウント、登録 | D1 の業務のテーブル | 業務のデータとして |
| KPI の月次の値 | D1 `kpi_monthly` | 無期限 |
| 計測用 Cookie | ブラウザ | 1 年 |

- 外部の解析サービスへは送りません。PostHog のコードや依存はリポジトリにありません（ADR 0005 と ADR の一覧に名前が残るだけです）。
- 利用計測は常時行い、ON/OFF の設定や同意の取得はありません。利用規約・プライバシーポリシーへの同意とは別に、ポリシーで項目と目的を説明する扱いです（[seo-brand-legal.md](seo-brand-legal.md)）。
- 退会したアカウントの ID は Analytics Engine から個別に消せず、3 か月の保持で消える扱いです。
- Analytics Engine と Web Analytics の保持期間は文書の記載で、公式文書では確かめていません。
- **根拠**: `docs/specs/analytics.md:14`、`docs/specs/privacy.md:70`、`docs/specs/privacy.md:74`、`docs/development.md:1059`、`docs/adr/0009-analytics-on-cloudflare.md:17`
- **区分**: Tetra 共通候補（計測）
- **引き継ぎの注意**: 「処理と保存は運営者と委託先 Cloudflare」とポリシーで約束しています。外部の解析サービスを足すと、ポリシーの改定が要ります。

### Cloudflare Web Analytics

- `apps/web` の本番ビルド（`VITE_PUBLIC_ORIGIN` が未設定か `https://tetraboard.net`）のときだけ、HTML の `</head>` の直前に `static.cloudflareinsights.com/beacon.min.js` のスクリプトをトークン付きで入れます。開発環境とローカルには入りません。
- 管理画面（`apps/admin`）の HTML には入りません。
- **根拠**: `apps/web/build/webAnalytics.ts:6`、`apps/web/vite.config.ts:31`
- **区分**: Tetra 共通候補（計測）
- **引き継ぎの注意**: トークンはソースに直書きです。値は公開のサイトタグです。

### Analytics Engine のデータセット

- binding は `USAGE_EVENTS`、問い合わせは `analytics` binding の `ANALYTICS_SQL`（SQL API）です。データセット名は変数 `USAGE_EVENTS_DATASET` にも同じ値を置き、`events.analyticsEngine."名前"` として問い合わせます。名前は英数字と `_` だけを許します。
- 本番は `tetraboard_usage_events`、開発環境は `tetraboard_usage_events_dev`、ローカルは `tetraboard_usage_events_local` です。
- 問い合わせは 1 回 10,000 行で、最大 20 ページです。`retryable` な失敗は 100 ms、200 ms の間隔で 2 回まで再試行します。SQL の失敗本文は応答やログに出しません。
- **根拠**: `apps/worker/wrangler.jsonc:8`、`apps/worker/wrangler.jsonc:16`、`apps/worker/wrangler.jsonc:74`、`apps/worker/wrangler.jsonc:163`、`apps/worker/src/kpi/query.ts:14`、`apps/worker/src/kpi/query.ts:19`
- **区分**: Tetra 共通候補（計測）
- **引き継ぎの注意**: SQL API は ADR 0009 の時点でベータ版です（`docs/adr/0009-analytics-on-cloudflare.md:41`）。

### 書き込みの共通の形

- すべてのイベントを `writeDataPoint({ indexes, blobs, doubles })` 1 回で書きます。`index1` はイベント名です。
- blob の並びは全イベント共通で、次の後ろにイベントごとの項目（`blob7` 以降）が続きます。各 blob は 256 文字で切り、`null` は空文字にします。

| 列 | 意味 |
| --- | --- |
| `blob1` | イベント名 |
| `blob2` | テストなら `1`、そうでなければ `0` |
| `blob3` | ゲーム ID（ないときは空） |
| `blob4` | ブラウザ ID（計測用 Cookie の値。ないときは空） |
| `blob5` | アカウント ID（内部 `user.id`。ないときは空） |
| `blob6` | イベントごとの ID（対局 ID、操作 ID、手続き ID など） |

- 1 つの書き込み口（リクエストや Durable Object の処理ごとに作る）から 250 件までしか書きません。書き込みの例外は警告ログだけで、処理を止めません。binding がなければ何もしません。
- ルームの Durable Object では、トランザクションの中で出たイベントを溜め、トランザクションが成功したら書きます。失敗したら捨てます。
- 業務のコードは Analytics Engine を直接呼ばず、`UsageEventWriter` を通します。
- **根拠**: `apps/worker/src/usageEvents/events.ts:94`、`apps/worker/src/usageEvents/writer.ts:8`、`apps/worker/src/usageEvents/transactionEvents.ts:20`、`apps/worker/src/durableObjects/gameRoom/createRuntime.ts:82`
- **区分**: Tetra 共通候補（計測）
- **引き継ぎの注意**: 列の位置の意味はイベントごとに違い、集計の SQL が `blob7` などの番号を直接使います。並びを変えると過去 3 か月のデータと集計が合わなくなります。

### 計測用 Cookie と訪問の目印

- Cookie 名は `tetraboard-2026.analytics`、値は UUID v4、`Path=/; Max-Age=31536000; SameSite=Lax`、HTTPS では `Secure` です。`HttpOnly` は付けません。値が UUID v4 の形でなければ、ないものとして扱います。
- 画面の HTML（GET、`Upgrade` なし、2xx の `text/html` か 304）を返すときに、Cookie がなく、User-Agent がブラウザなら発行します。このとき `Cache-Control` から `public` を除き、`private` を足します。
- 同じ条件の 2xx の HTML の `<head>` に `<meta name="tetraboard-visit" content="enabled">` を足します。304 には足しません。
- `/privacy`、`/terms`、`/admin`、`/admin/*`、`/api`、`/api/*` は Cookie も目印も対象外です。
- ブラウザの判定は、User-Agent に `Mozilla/` を含み、`bot`・`crawler`・`spider`・`headless` を含まないことです（大文字小文字を区別しない）。
- **根拠**: `apps/worker/src/usageEvents/browserId.ts:1`、`apps/worker/src/usageEvents/visit.ts:13`、`apps/worker/src/usageEvents/visit.ts:63`、`apps/worker/src/usageEvents/visit.ts:95`、`apps/worker/src/publicAssets.ts:203`、`packages/protocol/src/visits.ts:11`
- **区分**: Tetra 共通候補（計測）
- **引き継ぎの注意**: Cookie 名にサービス名が入っています。Tetra で共通の計測 ID にするなら、名前と既存 ID の引き継ぎを決める必要があります。

### 画面から送る送り先

| 送り先 | 本文の上限 | 受け付けの条件 | 記録しない場合 |
| --- | --- | --- | --- |
| `POST /api/visits` | 2,048 バイト。`path` は `/` で始まる 1,024 文字まで、参照元ホスト 253 文字まで、UTM 各 256 文字まで | `Origin` が `APP_ORIGIN`（違えば 403）、厳密な JSON（違えば 400） | ブラウザ以外、Cookie なし、対象外のパス（204 を返す） |
| `POST /api/funnel-events` | 512 バイト | 同上。デイリーパズルのクリア数がゲーム数を超える、解き始めのゲームが配信対象外なら 400 | ブラウザ以外、Cookie なし（204） |
| `POST /api/board-preview-views` | 256 バイト | 同上。`{ game }` だけ | ブラウザ以外、Cookie なし（204） |
| `POST /api/client-errors` | 2,048 バイト。`kind` 100 文字、`message` 200 文字まで | 同上 | なし（Cookie がなくても、ブラウザ以外でも記録する） |
| `POST /api/analytics/registration` | 8,192 バイト（超えると 413） | 同上。`{ id: UUID, entry, game }` | なし |

- 画面は `navigator.sendBeacon`（なければ `fetch` の `keepalive`）で送り、失敗は無視します。
- 画面発のイベントは、`blob2` を `0`、`blob5` を空にして記録し、ブラウザ ID は Cookie から付けます。
- 送る側の件数の制限は、`/api/funnel-events` が 1 つの画面（JavaScript の実行単位）で合計 1 分 20 件、`/api/client-errors` が 1 つの画面で 1 分 10 件です。サーバー側の件数制限はありません。
- **根拠**: `apps/worker/src/usageEvents/visit.ts:28`、`apps/worker/src/usageEvents/funnelEvents.ts:12`、`apps/worker/src/usageEvents/boardPreviewViews.ts:12`、`apps/worker/src/usageEvents/clientErrors.ts:16`、`apps/worker/src/usageEvents/registrationRoutes.ts:8`、`packages/protocol/src/visits.ts:3`、`packages/protocol/src/funnelEvents.ts:167`、`apps/web/src/shared/funnelEvents.ts:10`、`apps/web/src/shared/clientErrors.ts:29`
- **区分**: Tetra 共通候補（計測）
- **引き継ぎの注意**: 送り先には認証もサーバー側の件数制限もなく、Cookie を持つ任意の送信を記録します。

### イベントの一覧

「送る場所」は、画面発のものは画面の送信箇所と Worker の記録箇所、サーバー発のものは記録箇所です。項目は共通の `blob1`〜`blob5` を除き、`blob6` 以降と `double` を書きます。

| イベント名 | 送る場所（path:行） | 項目と意味 |
| --- | --- | --- |
| `visit_started` | 画面 `apps/web/src/shared/visits.ts:55`（起動時に 1 回。目印がある文書だけ）、Worker `apps/worker/src/usageEvents/visit.ts:46` | `blob3` パスに含まれるゲーム ID。`blob4` ブラウザ ID。`blob6` 空。`blob7` 画面の種類。`blob8` 参照元の分類（`direct`・`internal`・`search`・`social`・`other`、判定できなければ空）。`blob9` 参照元のホスト（`direct`・`internal` を含む）。`blob10`〜`blob12` `utm_source`・`utm_medium`・`utm_campaign`（英数字と `_.-` だけ、64 文字まで）。`blob13` 端末（`smartphone`・`tablet`・`pc`） |
| `page_viewed` | 画面 `apps/web/src/shared/funnelEvents.ts:46`（画面内の遷移でパスが変わったとき）、Worker `apps/worker/src/usageEvents/funnelEvents.ts:30` | `blob3` パスかルームのゲーム。`blob7` 画面の種類 |
| `entry_opened` | 画面 `apps/web/src/features/lobby/RoomEntryDialog.tsx:83`、Worker 同上 | `blob3` ゲーム。`blob7` 入口（`create`・`join`・旧 `quick`） |
| `entry_submitted` | 画面 `apps/web/src/features/lobby/useRoomEntry.ts:133`、Worker 同上 | `blob3` ゲーム。`blob7` 入口 |
| `room_created` | 画面 `apps/web/src/features/lobby/useRoomEntry.ts:282`、Worker 同上 | `blob3` ゲーム。`blob6` 部屋の世代（`instanceId`）。`blob7` 入口（`create`・`quick`）。`double1` CPU の数（0〜3） |
| `room_joined` | 画面 `apps/web/src/features/lobby/useRoomEntry.ts:197`、Worker 同上 | `blob3` ゲーム。`blob6` 部屋の世代。`blob7` `join` |
| `entry_failed` | 画面 `apps/web/src/features/lobby/useRoomEntry.ts:131`、Worker 同上 | `blob3` ゲーム。`blob7` 入口。`blob8` 失敗の理由（ルーム API のエラー種別と画面の種別の 23 種） |
| `local_cpu_match_started` | 画面 `apps/web/src/features/practice/usePractice.ts:172`（`practiceAnalytics.ts:5` で組み立て）、Worker 同上 | `blob3` ゲーム。`blob6` ローカル対局 ID（UUID v4）。`blob7` 入口（`lobby`・`direct`・`rematch`・`restart`・廃止した `top_button`）。`blob8` モード。`double1` CPU レベル（1・2）。`double2` CPU の数（4 人用 3、2 人用 1） |
| `local_cpu_match_ended` | 画面 `apps/web/src/features/practice/usePractice.ts:111`（完了）、`apps/web/src/features/practice/usePractice.ts:119`（打ち切り）、Worker 同上 | `blob3` ゲーム。`blob6` ローカル対局 ID。`blob7` 結果（`completed`・`abandoned`）。`blob8` 理由（完了は `finished`・`checkmate`・`no_legal_actions`・`resigned`、打ち切りは `left`・`restart`）。`double1` CPU レベル。`double2` 順位（打ち切りは 0）。`double3` 手数（10,000 まで）。`double4` 開始からのミリ秒（24 時間まで） |
| `tournament_cta_viewed` | 画面 `apps/web/src/features/tournaments/ResultTournamentCard.tsx:84`、`apps/web/src/features/tournaments/TournamentLobbyBand.tsx:39`、Worker 同上 | `blob3` 大会のゲーム。`blob6` 大会番号。`blob7` 置き場所（`room_result`・`practice_result`・`general_lobby`）。`blob8` 大会の状態（`upcoming`・`active`）。`blob9` 本人のエントリー状態（`entered`・`not_entered`・`unknown`） |
| `tournament_cta_clicked` | 画面 `apps/web/src/features/tournaments/ResultTournamentCard.tsx:99`、`apps/web/src/features/tournaments/TournamentLobbyBand.tsx:100`、Worker 同上 | `blob3`・`blob6`〜`blob8` は表示と同じ。`blob9` 押した操作（`entry`・`join`・`detail`。`join` は開催中だけ） |
| `tournament_entered` | 画面 `apps/web/src/features/tournaments/useTournament.ts:765`、Worker 同上 | `blob3` 大会のゲーム。`blob6` 大会番号。`blob7` 入口（3 つの置き場所、`lobby`、`detail`） |
| `tutorial_started` | 画面 `apps/web/src/features/practice/FourShogiPracticeView.tsx:56`、Worker 同上 | `blob3` ゲーム、`blob7` 入口 |
| `tutorial_completed` | 画面 `apps/web/src/features/practice/FourShogiTutorialView.tsx:36`、Worker 同上 | `blob3` ゲーム、`blob7` 入口 |
| `daily_puzzle_opened` | 画面 `apps/web/src/features/dailyPuzzle/DailyPuzzlePage.tsx:58`、Worker 同上 | `blob6` 回数。`blob7` 入口（`?ref=share` なら `share`、ほかは `direct`） |
| `daily_puzzle_started` | 画面 `apps/web/src/features/dailyPuzzle/useDailyPuzzleRecord.ts:230`、Worker 同上 | `blob3` 最初に指したゲーム。`blob6` 回数 |
| `daily_puzzle_completed` | 画面 `apps/web/src/features/dailyPuzzle/useDailyPuzzleRecord.ts:246`、Worker 同上 | `blob6` 回数。`double1` クリア数（0〜配信ゲーム数） |
| `daily_puzzle_share_clicked` | 画面 `apps/web/src/features/dailyPuzzle/DailyPuzzleSummary.tsx:54`、Worker 同上 | `blob6` 回数 |
| `board_preview_viewed` | 画面 `apps/web/src/features/lobby/boardPreviewView.ts:24`（ロビーの「みんなの投稿」が画面に入ったとき 1 回。`LobbyPostPreview.tsx:99`）、Worker `apps/worker/src/usageEvents/boardPreviewViews.ts:23` | `blob3` ゲーム。ほかの項目なし |
| `client_error` | 画面 `apps/web/src/shared/clientErrors.ts:56`（`error`）、`apps/web/src/shared/clientErrors.ts:64`（`unhandledrejection`）、`apps/web/src/shared/roomResponseValidation.ts:69`（ルームの応答の検証失敗）、Worker `apps/worker/src/usageEvents/clientErrors.ts:22` | `blob4` ブラウザ ID（なければ空）。`blob7` 画面の種類。`blob8` エラーの種類（例外名、`UnhandledRejection` など）。`blob9` メッセージ（URL のクエリとハッシュを除き 200 文字まで） |
| `registration`（入口） | 画面 `apps/web/src/features/account/registrationAnalytics.ts:26`（`AccountMenu.tsx:91`、`AppNavigation.tsx:136`、`ProfileForm.tsx:78`、`useSocialSignIn.ts:44`）、Worker `apps/worker/src/usageEvents/registrationRoutes.ts:22` | `blob3` ゲーム。`blob6` 手続き ID。`blob7` `entry`。`blob8` 入口（`account-menu`・`mobile-navigation`・`login-page`・`guest-account`・`room-result`・`rated-match`・`profile-edit`・`account-link`・`unknown`）。アカウント ID なし |
| `registration`（OAuth 開始） | Worker `apps/worker/src/usageEvents/registration.ts:118`（`apps/worker/src/routes/accountAuthRoutes.ts:142`） | 入口と同じ列。`blob7` `oauth_start`。ログイン中ならアカウント ID と本人のテスト区分を付ける。入口の情報がなければ新しい手続き ID と `unknown` |
| `registration`（OAuth の完了） | Worker `apps/worker/src/usageEvents/registration.ts:96`（`apps/worker/src/routes/accountAuthRoutes.ts:76`） | Google・Discord・X の callback で、セッション Cookie が発行され、エラーや退会画面への遷移でないときに 2 件書く。`blob7` `oauth_success` と、新しいアカウントなら `registered`、ほかは `existing_login`。`blob6` 空、`blob8` `unknown`、ゲストと退会済みは書かない |
| `registration`（プロフィール完了） | Worker `apps/worker/src/usageEvents/registration.ts:103`（`apps/worker/src/routes/accountRoutes.ts:157`） | `blob7` `profile_complete`。`blob6` 空、`blob8` `unknown` |
| `guest_created` | Worker `apps/worker/src/usageEvents/funnelEvents.ts:39`（`apps/worker/src/routes/guestRoutes.ts:92`） | `blob4` ブラウザ ID。`blob5` 作ったゲストのアカウント ID。テストにしない |
| `match_started` | ルームの Durable Object `apps/worker/src/adapters/room/usage.ts:148`（`packages/contexts/room/src/use-cases/start.ts:40`、`apps/worker/src/flows/matchmakingRoom/start.ts:127`、`apps/worker/src/flows/tournamentRoom/start.ts:180`） | `blob3` ゲーム。`blob6` 対局 ID。`blob7` モード（なければ `standard`）。`blob8` 対局の種類（`normal`・`rated`・`tournament`・`unknown`）。`double1` 人間の数。`double2` CPU の数。テストは人間の参加者全員がテストのとき |
| `match_participant` | 同 `apps/worker/src/adapters/room/usage.ts:163`（開始時に人間の席ごと） | `blob4` ブラウザ ID（入室時の Cookie。マッチングと大会のルームでは空）。`blob5` アカウント ID。`blob6` 対局 ID。`blob7` ゲストなら `1` |
| `match_ended` | 同 `apps/worker/src/adapters/room/usage.ts:82`（`packages/contexts/room/src/use-cases/progress.ts:19` の完了、`packages/contexts/room/src/use-cases/close.ts:7` の打ち切り） | `blob6` 対局 ID。`blob7` 結果（`completed`・`abandoned`）。`blob8` 終了の理由（ゲームの結果の理由、打ち切りは `abandoned`、不明は `unknown`）。`double1` 対局の長さ（ミリ秒） |
| `matchmaking` | マッチングの Durable Object `apps/worker/src/adapters/matchmaking/runtime.ts:38`（受付 `packages/contexts/matchmaking/src/use-cases/join.ts:42`、成立 `prepare.ts:52`、取消・失敗 `rollback.ts:17`、再試行 `rollback.ts:111`）、開始はルーム `apps/worker/src/adapters/room/usage.ts:169` | `blob3` ゲーム。`blob5` アカウント ID。`blob6` 操作 ID。`blob7` 段階（`accepted`・`matched`・`started`・`cancelled`・`failed`・`retry`）。`blob8` 理由（`cpu_capacity`・`ai_unavailable`・`connection_timeout`・`lease_expired`・`invalidated`・`cancelled`・`unavailable`、なければ空）。`blob9` レート戦なら `1`。`double1` 待ち時間（ミリ秒。成立のときだけ、ほかは 0）。`double2` 人間の数（ないときは 0） |
| `room_closed_unstarted` | ルームの Durable Object `apps/worker/src/adapters/room/usage.ts:58`（作成 `packages/contexts/room/src/use-cases/create.ts:40` で待ち始めを保存し、閉鎖 `close.ts:8` で記録） | `blob3` ゲーム。`blob6` 部屋の世代。`double1` 作成から閉鎖までのミリ秒。`double2` 閉鎖時の CPU の数。テストは作成した人のアカウントで決める。マッチングと大会のルームは作成の処理を通らないので対象外 |

- 画面の種類（`blob7`）は `general-lobby`（`/`）、`lobby`（`/games/*`）、`practice`（`/games/{ゲーム}/practice`）、`room`（`/rooms/*`）、`replay`（`/account/matches/*`、`/matches/*`）、`setup`（`/account/setup`）、`login`、`account`（`/account`）、`other` です。
- `page_viewed` は、クエリやハッシュだけの変化と `/privacy`・`/terms`・`/admin` では送りません。最初の画面は `visit_started` で数えます。
- `client_error` は、メッセージが `Script error.` のもの、別オリジンのファイルで起きたもの、同じ画面で一度送った種類とメッセージの組を送りません。
- デイリーパズルとチュートリアルのイベントは集計も管理画面への表示もありません。`board_preview_viewed`、`client_error`、`page_viewed`、入室の段階、`guest_created`、`room_closed_unstarted` も KPI の計算には使っていません。
- 対局の開始・参加・終了に使う識別（ブラウザ ID、アカウント ID、テスト、ゲスト）は、ルームの Durable Object の KV に `analytics-player:{playerId}` で、進行中の局は `analytics-active`、未開始のルームの待ち始めは `analytics-waiting-room` で持ちます。キー名は進行中の局を引き継ぐため変えていません。
- **根拠**: `apps/worker/src/usageEvents/events.ts:11`、`apps/worker/src/usageEvents/events.ts:110`、`apps/worker/src/usageEvents/events.ts:167`、`packages/protocol/src/funnelEvents.ts:6`、`packages/protocol/src/funnelEvents.ts:104`、`packages/protocol/src/funnelEventSchema.ts:47`、`packages/protocol/src/registrationAnalytics.ts:3`、`apps/worker/src/usageEvents/acquisition.ts:13`、`apps/worker/src/usageEvents/acquisition.ts:60`、`apps/worker/src/usageEvents/matches.ts:23`、`apps/worker/src/flows/matchmakingRoom/prepareStorage.ts:53`、`apps/worker/src/flows/tournamentRoom/prepareStorage.ts:56`、`packages/protocol/src/matchKinds.ts:4`
- **区分**: Tetra 共通候補（計測）。対局・マッチング・大会・デイリーパズル・ローカル CPU のイベントは TetraBoard 固有
- **引き継ぎの注意**: `room_created` の入口 `quick` と、ローカル CPU 対局の入口 `top_button` は旧画面のための受け付けで、今の画面からは送りません。`entry_failed` の理由は、ルーム API のエラー種別を増やすと型検査で足りないことが分かるようにしています（`packages/protocol/src/funnelEventSchema.ts:141`）。

### 参照元と端末の分類

- 参照元は、画面が送る `document.referrer` のホストだけを使います。空なら `direct`、自サイトのホストなら `internal` です。検索（google.com、google.co.jp、bing.com、yahoo.co.jp、search.yahoo.co.jp、yahoo.com、search.yahoo.com、duckduckgo.com、search.brave.com、ecosia.org と各 `www.`）は `search` です。SNS・動画・配信（x.com、t.co、twitter.com、youtube.com、m.youtube.com、youtu.be、facebook.com、m.facebook.com、l.facebook.com、instagram.com、threads.net、twitch.tv、discord.com、discord.gg、bsky.app、reddit.com、line.me と各 `www.`）は `social` です。ほかの正しいホスト名は `other`、不正なものは分類なしです。
- 端末は User-Agent から決めます。`iPad|Tablet|Kindle|Silk|Android（Mobile なし）` はタブレット、`Mobile|iPhone|iPod|Windows Phone` はスマートフォン、ほかは PC です（判定できない UA も PC にします）。
- **根拠**: `apps/worker/src/usageEvents/acquisition.ts:1`、`apps/worker/src/usageEvents/acquisition.ts:13`、`apps/worker/src/usageEvents/acquisition.ts:60`、`apps/worker/src/usageEvents/visit.ts:58`、`apps/web/src/shared/visits.ts:5`
- **区分**: Tetra 共通候補（計測）
- **引き継ぎの注意**: 特になし

## 食い違い・未決・見直し候補

### docs と実装の食い違い

- 計測の仕様は、KPI の画面に Analytics Engine の間引き（`_sample_interval` が 1 を超える行）を表示するとしています。実装は `_sample_interval` を問い合わせず、いつも `sampling: "unknown"` を返し、画面は「間引きの有無は確認できません」を出します。集計も `COUNT(*)` のままで補正しません。docs: `docs/specs/analytics.md:149`、`docs/adr/0009-analytics-on-cloudflare.md:39`。実装: `apps/worker/src/kpi/report.ts:36`、`apps/admin/src/Kpi.tsx:471`。
- 計測の仕様は、ブラウザ以外のアクセスは記録しないとしています。`/api/client-errors` は User-Agent も Cookie も確かめずに記録します。docs: `docs/specs/analytics.md:32`。実装: `apps/worker/src/usageEvents/clientErrors.ts:16`。
- 計測の仕様は、ブラウザのエラーを「1 つのブラウザから 1 分に 10 件まで」としています。実装は画面（タブ）ごとの制限で、サーバー側の制限はありません。同じ種類とメッセージの組は画面の寿命の間 1 回だけです。docs: `docs/specs/analytics.md:72`。実装: `apps/web/src/shared/clientErrors.ts:17`。
- 計測の仕様の「対局への参加」はブラウザ ID を持つとしていますが、マッチングと大会のルームの参加者はブラウザ ID が空です。docs: `docs/specs/analytics.md:42`、`docs/specs/analytics.md:132`。実装: `apps/worker/src/flows/matchmakingRoom/prepareStorage.ts:55`、`apps/worker/src/flows/tournamentRoom/prepareStorage.ts:58`。
- 計測の仕様の「対局者数」は、テストと退会済みのアカウントを除くことを書いていません。実装は両方を除きます。docs: `docs/specs/analytics.md:138`。実装: `apps/worker/src/kpi/business.ts:38`。
- ADR 0005 は管理画面を 3 画面にし、Cloudflare Access で守り、ユーザー一覧とアカウント ID 一覧による認可をやめるとしています。ADR 0009 もユーザー一覧と最終ログイン日時の削除を決めています。実装は `ADMIN_ACCOUNT_IDS` による認可で、ユーザー一覧（最終ログイン日を含む）を含む 8 画面です。ADR の一覧は 0005 を「分析の部分を 0009 で置き換え」とだけ書いています。docs: `docs/adr/0005-posthog-and-admin.md:21`、`docs/adr/0009-analytics-on-cloudflare.md:26`、`docs/adr/README.md:21`。実装: `apps/worker/src/admin/auth.ts:24`、`apps/admin/src/AdminNavigation.tsx:30`、`apps/worker/src/admin/users.ts:61`。
- README の「管理画面」は画面を「KPI」と 7 つの運営画面とだけ書き、画面のない決済の管理 API とデイリーパズルの残り日数の表示に触れていません。docs: `README.md:592`。実装: `apps/worker/src/routes/paymentAdminRoutes.ts:49`、`apps/admin/src/Kpi.tsx:31`。

### 未決

- README の KGI・KPI（四人リバーシに限った初回完了と再対局、満足度「また遊びたい」70%、重大障害 0 件、1 か月目の目標値）は、今の KPI の画面のどの値と対応させるかが決まっていません。満足度と品質は計算していません。`README.md:720`、`README.md:736`、`apps/admin/src/Kpi.tsx:257`。
- テストのアカウント（`user.isTestUser`）を誰がどう設定するかの手順が文書にもコードにもありません（未確認）。`apps/worker/src/db/schema/auth.ts:28`、`docs/specs/analytics.md:12`。
- デイリーパズルのイベントの集計と表示は「まだありません」のままで、予定も書かれていません。`docs/specs/analytics.md:122`。
- 保存した `kpi_monthly` を見る画面や API がありません。何に使うかが決まっていません。`apps/worker/src/kpi/monthly.ts:28`。
- Analytics Engine の保持 3 か月、Web Analytics の保持 6 か月、SQL API の `_sample_interval` の扱いは、文書の記載か「未確認」のままです。`docs/specs/analytics.md:18`、`apps/worker/src/kpi/report.ts:36`。

### 見直し候補

- マッチングと大会のルームの参加にブラウザ ID がないため、レート戦と大会だけで遊んだブラウザは対局開始率と大会への導線の再対局率に入りません。`apps/worker/src/flows/matchmakingRoom/prepareStorage.ts:55`、`apps/worker/src/kpi/calculations.ts:261`、`apps/worker/src/kpi/tournamentCta.ts:177`。
- 月次の保存は前月の終了直後に一度だけ計算し、`INSERT OR IGNORE` で固定します。月末に初完了したアカウントは再対局率の分母から外れたまま残ります。`apps/worker/src/kpi/monthly.ts:30`、`apps/worker/src/kpi/calculations.ts:53`。
- 画面発の送り先（訪問、段階、エラー、掲示板のプレビュー、登録の入口）は認証もサーバー側の件数制限もなく、Cookie を持てば任意の値を記録できます。`apps/worker/src/usageEvents/funnelEvents.ts:12`、`apps/worker/src/usageEvents/registrationRoutes.ts:8`。
- テストの判定を期間内のイベントだけから作るため、期間内にテストの記録がないテストのブラウザは除けません。`apps/worker/src/kpi/events.ts:9`。
- 管理画面に送られない段階名 `profile_required` の表示名と、廃止した入口 `top_button` の表示名が残っています。`apps/admin/src/Kpi.tsx:106`、`apps/admin/src/Kpi.tsx:189`、`packages/protocol/src/funnelEvents.ts:72`。
- 集計の SQL が `blob7` などの列番号を直接使い、列の意味はイベントごとに違います。Tetra へ移すときは、イベントごとの列の定義を 1 か所にまとめるかを検討できます。`apps/worker/src/usageEvents/events.ts:94`、`apps/worker/src/kpi/events.ts:43`。
