# デプロイと環境

本番と開発環境の構成、デプロイの流れ、初回設定、障害時の対応です。

## 概要

developは `https://dev.tetraboard.net` へCI成功後に自動公開します。入口は SvelteKit の画面の Worker `tetraboard-web-dev`（`dev.tetraboard.net` の Custom Domain）で、自分のルートにないリクエストを Service Binding でサーバーの Worker `tetraboard-dev` へ渡します（[ADR 0026](../adr/0026-sveltekit-client-worker.md)）。`tetraboard-dev.chaossi-lab.workers.dev` を直接開いた画面は `https://dev.tetraboard.net` へ308転送し、`/api` はそのまま受けます。サーバーの Workerは `tetraboard-dev`、D1は `tetraboard-dev-db`、R2は `tetraboard-dev-objects` とし、対局状態・アカウント・画像・棋譜を本番と分離します。本番データをコピーせず空の状態から開始します。誰でも利用できますがHTTPとHTMLのnoindexで検索対象外にします。canonicalは開発URL、サイトマップは空とし、robots.txtからサイトマップを案内しません。本番ドメイン・データ・検索設定は維持します。

本番URLは `https://tetraboard.net`、Worker名は `tetraboard-2026`、D1名は `tetraboard-2026-prod-db` です。Worker 1つでWeb画面・管理画面・HTTP API・WebSocketを配信します。GitHub ActionsはmainのCI成功後にD1マイグレーションとデプロイを行います。CloudflareのGit連携による別の自動公開は設定しません。

初回は差分と検証結果を確認し、開発者の承認後にマージ・公開します。以後はPRのマージが本番更新の契機です。ローカルのデータは本番へ移行せず、開発環境を設け、PRごとのプレビューは設けません。`tetraboard-2026.chaossi-lab.workers.dev` はパスとクエリを保持して本番ドメインへ308転送します。ドメインをまたいだログイン状態・タブ内の参加資格は引き継がず、再ログイン・再入室します。旧版の `/profile` はマイページ、`/games/game-…` の棋譜と `/guest/name` はリバーシロビーへ案内します。旧ルームは移行せず、存在しない部屋には既存のエラー画面とロビーへの導線を表示します。

## ブランチと公開先

ブランチ、マージ、公開の承認のルールは [AGENTS.md](../../AGENTS.md) にあります。PRのマージが公開の契機です。

| 設定           | 本番の値                                          |
| -------------- | ------------------------------------------------- |
| Wrangler環境   | `production`                                      |
| Worker         | `tetraboard-2026`                                 |
| URL            | `https://tetraboard.net`                          |
| D1             | `tetraboard-2026-prod-db`                         |
| D1接続名       | `APP_DB`                                          |
| R2             | `tetraboard-2026-objects-prod` / `OBJECT_STORAGE` |
| Durable Object | `GAME_ROOM` / `GameRoom`（SQLite）                |

本番用D1はAPACの配置ヒントで新規作成済みです。IDは `env.production.d1_databases` に記載しています。通常の `bun run dev` とWorkerテストはトップレベルのローカルDBだけを利用します。productionの `remote: false` はローカル実行時にリモートDBへ接続しない指定で、本番Workerでは本番D1へ接続します。ローカルデータは移行しません。

## 初回の認証設定

開発環境の初回準備・ブランチ移行は次節に従います。本番用の既存Secretは維持します。

## 開発環境の準備と移行

`env.development` はWorker `tetraboard-dev`、公開URL `https://dev.tetraboard.net`（`APP_ORIGIN`）、D1 `tetraboard-dev-db`、R2 `tetraboard-dev-objects` を使います。GAME_ROOMはこのWorker専用のSQLite Durable Objectです。本番からデータをコピーせず、アカウントも新規登録します。

1. 初回のみ最新mainからdevelopを作成します。初回ブランチ作成は直接push禁止の例外です。そこから作業ブランチを作り、設定変更はdevelop向けPRにします。
2. Cloudflareの認証を用意し、`apps/worker` で `bunx wrangler d1 create tetraboard-dev-db --location apac` と `bunx wrangler r2 bucket create tetraboard-dev-objects` を実行します。返されたD1 IDを `env.development.d1_databases` に記録します。ゼロ始まりIDは未準備の印で、開発用リモートmigration・deployコマンドは停止します。dry-runは実リソースの存在や権限を保証しません。
3. GitHub Actionsの専用APIトークンが開発用D1・R2も操作できることを確認します。Google・Discordの既存OAuthアプリに開発URLの `/api/auth/callback/google`・`/api/auth/callback/discord` を追加します。
4. `wrangler secret put <名前> --env development` でGoogle・Discord設定を登録します。BETTER_AUTH_SECRET・FEEDBACK_HASH_SECRET・MODERATOR_TOKENは開発専用の乱数を使います。秘密値は会話・ログ・Gitに記載しません。Secret登録がWorkerを作成する場合も初回公開承認後に行います。初回マージ前に必要なSecretを揃えます。
5. 検証結果と差分の承認後、developへマージして初回公開します。開発環境で登録した本人のIDをADMIN_ACCOUNT_IDSに設定し、ログイン・画像・棋譜・ルーム・WebSocket再接続・管理画面と本番データとの分離を確認します。
6. 開発環境の動作確認後、GitHubの既定ブランチをdevelopへ変更します。未マージPRがあれば差分を確認してdevelop向けに変更します。その後develop→mainのリリースPRを提出し、CI成功と開発者承認後にマージします。

開発用コマンドは `bun run build:development`、Workerの `deploy:dry-run:development`、`db:migrate:development`、`deploy:development` です。公開確認は `bun scripts/checkDeployment.ts https://dev.tetraboard.net development`。本番は既存コマンドを維持します。リモートmigrationは通常Actionsからのみ実行します。

開発ビルドはVITE_PUBLIC_ORIGINとVITE_SEARCH_INDEXABLEを設定し、初期HTMLと画面内遷移のcanonical・robotsを一致させます。開発Workerは101応答を除いてX-Robots-Tagを付与します。robots.txtはnoindexを読めるようクロールを許可し、サイトマップの案内を省きます。サイトマップは空のXMLです。本番のSEO確認は維持します。

緊急修正も原則develop経由です。復旧は修正またはrevertのPRで行い、DB・Durable Object保存形式と旧コードの互換性を確認します。マイグレーションの自動巻き戻しはしません。

## 本番の認証設定

1. Cloudflareで本プロジェクト専用APIトークンを新規作成します。「Edit Cloudflare Workers」を基に、対象アカウントだけを選び、Workersの公開に必要な権限とD1の編集権限と対象R2バケットを読み書きできる権限を付与します。workers.devでの公開には独自ドメインのZone権限は不要です。ローカルWranglerのOAuthトークンや他プロジェクトのトークンは流用しません。
2. GitHubのリポジトリ設定 → Secrets and variables → Actions → Repository secretsに `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を登録します。値をソース・PR・会話・ログに記載しません。GitHub Environmentは利用しません。
3. 初回公開直後に `bunx wrangler secret put MODERATOR_TOKEN --env production` を `apps/worker` から実行し、運営者API専用の十分に長い乱数を非表示の入力欄へ渡します。APIトークンとは別の値を使い、運営者の安全な保管先で管理します。未登録の間は運営者APIの認証は成功しません。登録後に認証付き運営者APIを確認します。

CloudflareのGit連携は設定せず、公開経路はこのリポジトリのActionsに一本化します。本番Worker・D1の名前は今後も変更せず、ドメインを変える場合も同じリソースを利用します。

## CI/CDの流れ

CIの実行範囲は[CIの実行範囲](../testing.md#ciの実行範囲)を参照してください。工程別の秒数をsummaryへ記録します。CIは型検査後の `build:assets` で重複検査を避けます。PRジョブはCloudflareの認証情報を使いません。

公開確認スクリプトの `scripts/checkDeployment.ts` はWebの `tsconfig.build.json` に含め、通常の型チェックと本番・開発ビルドでも検査します。本番だけが通るサイトマップの検証分岐も、未定義変数やimport漏れを公開前に検出します。

main・developのpushでは、`checks` ジョブが同じ実行の対象環境の成果物をデプロイジョブへ渡します。`ai` ジョブ（AIに関わる差分があるときとmainへのpushで実行）がlinux/amd64の3種類のイメージをビルドし、4コンテナを起動して全採用設定の合法手・版と4並列を検証します。`checks` の成功と、`ai` の成功またはskipを公開条件にします。成果物名は環境とSHAを含みます。対象ブランチの先頭SHAをD1マイグレーションの前後に確認し、古い実行なら公開をスキップします。mainはproduction、developはdevelopmentへ公開します。同時デプロイを環境別に禁止し、進行中のデプロイは途中キャンセルしません。先頭確認後の更新は次の実行で公開します。

SvelteKit で作り直している画面の Worker（`apps/web-svelte`、[ADR 0026](../adr/0026-sveltekit-client-worker.md)）は、developへのpushでだけ、サーバーの Worker のデプロイの後に `tetraboard-web-dev` へ出します（`bun run --cwd apps/web-svelte deploy:development`）。開発の公開 URL `https://dev.tetraboard.net` はこの Worker の Custom Domain なので、サーバーの Worker の公開確認（`scripts/checkDeployment.ts`）も、画面の Worker を出した後に行います。この Worker はビルドの時に環境を決め、出す前に `scripts/verifyDeployConfig.ts` で Worker の名前と Service Binding `API` の行き先が開発環境のものかを確かめます。公開後は `bun run --cwd apps/web-svelte check:deployment https://dev.tetraboard.net` で、画面の Worker 自身の応答と、Service Binding 越しの `/api/healthz` とトップページを確かめます。mainでは出しません。本番の入口の切り替え（T5）で手順を足します。

独自ドメインの変更時はCD用APIトークンに対象Zoneの読み取り権限と、対象アカウントのWorkersルート・独自ドメインを更新できる権限があることを確認します。

公開後は `scripts/checkDeployment.ts` でトップページのHTML、`/api/healthz` の応答、公開ルーム一覧のスキーマ、全16戦法の画像URLの成功応答・JPEGのContent-Type・ファイル先頭の識別バイトを検証します。実画像のデコードは行いません。各リクエストにはタイムアウトと最大5回の再試行を設けています。チェック・マイグレーション失敗時はデプロイへ進まず、公開後の確認失敗もActionsの失敗として残ります。

## 掲示板の初回公開

公開確認を終えたら、[掲示板の仕様](../specs/board.md)に従って開発者の承認を得て、管理画面の「掲示板」で投稿受付を開始します。受付を開いた後、ゲームロビーで掲示板の公開案内を確認します。連携済みの導線と、未連携から登録・初回設定を経た復帰先がそのゲームの掲示板になることを確認します。案内を一度表示したブラウザーでページを再読み込みし、再表示されないことも確認します。

## 本番構成のローカル確認

リポジトリのルートから順に実行します。

```sh
bun run check
bun run build
bun run --cwd apps/worker deploy:dry-run
bun run --cwd apps/worker db:migrate:preview
bun run --cwd apps/worker preview:production
```

最後のコマンドはローカルサーバーを継続実行します。別のターミナルで `bun scripts/checkDeployment.ts http://127.0.0.1:8788` を実行します。プレビュー用DBは `.wrangler/production-preview` に隔離し、本番には書き込みません。
ブラウザで `/games/four-reversi` と `/rooms/<ID>` を直接開き、招待・参加・観戦・CPU対戦・チャット・再接続を確認します。未知の `/api/*` がSPAのHTMLにならないこと、WebSocketのUpgradeと資格確認・部屋世代の照合が保たれることも確認します。Workerテストは `/api` 経由のJSON・認証・WebSocketと404を検証します。

初回公開後も本番URLで上記の主要導線を確認し、作成した確認用ルームから退室します。本番のマイグレーションはActionsからのみ適用し、ローカル確認時に `db:migrate:production` を使わないでください。

## 失敗時の対応と将来のドメイン

- CI失敗は修正してPRを更新します。秘密値不足や認証エラーはRepository secretsと権限を確認します。秘密値はログへ出さず、初回は必要なSecretが揃うまでマージしません。
- マイグレーションは旧コードでも動く追加変更を基本とし、破壊的な変更は段階を分けて別途承認します。マイグレーション失敗時は公開されません。適用済みの変更は公開失敗やスキップ時にも残るため、自動でDBを巻き戻しません。
- 公開後に不具合があれば、修正またはrevertのPRをCI成功後にマージして再デプロイします。DBやDurable Objectの保存形式に変更がある場合は旧コードとの互換性を確認し、互換性がなければ修正を前進適用します。
- TB-75 で migration を `0058_baseline.sql` にまとめる前のコードへ戻すときは、本番と開発の D1 はそのままで動きます。どちらも `d1_migrations` に 0001〜0057 の行が残っているので、戻した古い migration はすべて適用済みとして扱われます。基準だけで作った D1（ローカル、新しい環境）は 0001 から当てようとして失敗するので、作り直します。
- TB-221（掲示板の返信の通知）より前のコードへ戻すときは、`0061_board_reply_notifications.sql` はそのまま残します（種類の CHECK を広げただけで、旧コードも読み書きできます）。ただし旧 Worker は返信の通知（`kind='reply'`）を検証できず、その行が 1 件でもある受取人のベルの一覧を 503 にします。戻す前に、戻す環境の D1 で返信の通知の行を消します。

  ```sh
  mise exec -- bun run --cwd apps/worker wrangler d1 execute APP_DB --env production --remote --command "DELETE FROM notification_events WHERE kind='reply'"
  ```

  開発環境では `--env development` にします。消えるのは返信の通知と、その個別既読（`ON DELETE CASCADE`）だけです。既存の 3 種類の通知、個別既読、全体既読の基準は残ります。消した返信の通知は、新しいコードへ戻しても作り直されません。また、新しい Web を開いたままのタブは一覧の取得に `replies=1` を付けるので、旧 Worker では 400 になり、再読み込みするまでベルを取得できません。
- Actionsの実行履歴とCloudflareのWorkerログで障害を確認します。デプロイ時にはWebSocketが切断されるため、公開後に再接続も確認します。
- 本番ドメインは `tetraboard.net` です。Worker・D1・R2の名前とIDを維持します。旧workers.dev URLは同じパス・クエリで308転送します。転送を静的アセットより先に処理するため `run_worker_first: true` と `ASSETS` を設定し、`/api` と `/api/*` はHono、画面・画像は `ASSETS.fetch` へ渡します。
- 旧版の `/profile` は `/account`、`/games/game-…` と `/guest/name` は `/games/four-reversi` へ302転送します。旧ルーム・棋譜は移行しません。旧ルームの取得失敗は既存のエラー画面からロビーへ戻れます。ログイン状態とオリジン別の `sessionStorage` は移行せず、再ログイン・再入室します。
- 切替前にアカウントの追加移行を済ませ、CI成功後にドメイン・`APP_ORIGIN`・CIの `PRODUCTION_URL` を同じ変更で切り替えます。ドメインの割当先、HTML・API・WebSocket、Googleログイン、プロフィールと既存棋譜を確認した後、旧Worker `tetraboard`、旧D1 `tetraboard-db-prod`、旧R2 `tetraboard-objects-prod` を削除します。削除前に旧版へ戻す場合は、ドメインの割当先を旧Workerへ戻します。

### TB-254 より前の Worker への切り戻し

TB-254（ルーム名）より前の Worker へ戻す場合も、`0063_room_name.sql` で追加した列は残します。旧 Worker の保存スキーマで読めるよう、現行 Worker が動いている間に名前を消します。旧 Worker は索引の `room_name` を更新しないため、番号の再利用に備えて索引からも名前が消えたことを確認します。

1. ルーム名の作成・変更が止まり、索引への書き込みが反映された状態で、戻す環境の D1 から名前付きの部屋番号を取得します。

   ```sh
   mise exec -- bun run --cwd apps/worker wrangler d1 execute APP_DB --env production --remote --command "SELECT room_id FROM room_index WHERE room_name IS NOT NULL ORDER BY room_id"
   ```

2. 取得した部屋ごとに、現行 Worker の管理 API を呼びます。`ROOM_CODE` は取得した5桁の番号、`TB254_ADMIN_COOKIE_FILE` は対象環境の管理者セッションを入れた curl 用の Cookie ファイルです。URL と `Origin` は同じ環境の `APP_ORIGIN` に揃えます。

   ```sh
   APP_ORIGIN=https://tetraboard.net
   ROOM_CODE=12345
   curl --fail-with-body --request POST \
     --header "Origin: ${APP_ORIGIN}" \
     --cookie "${TB254_ADMIN_COOKIE_FILE}" \
     "${APP_ORIGIN}/api/admin/rooms/${ROOM_CODE}/room-name/clear"
   ```

3. 索引への反映を待ち、手順1の SELECT が0件になったことを確かめてから戻します。管理 API が 404 を返した部屋は、閉鎖の反映後に索引の名前が消えたことを同じ SELECT で確かめます。名前の書き込みが続く場合や、索引への反映を確認できない場合は修正を前進適用します。

   索引の書き込みが失敗して再送を待っている部屋は、保存状態に名前があっても索引に出ないため、この手順では見つけられません。D1 の障害と切り戻しが重なったときは、この手順で戻さず前進適用します（2026-12-01 に開発者が決定）。

開発環境では `--env development` と `APP_ORIGIN=https://dev.tetraboard.net` を使います。削除 API は保存状態から名前のキーを取り除き、索引の名前を `NULL` にします。閉鎖したルームも索引の名前が `NULL` になります。

## Cloudflare のレート制限ルール

本番のゾーン（`tetraboard.net`）に、ルームの作成・入室・WebSocket を IP ごとに抑えるレート制限ルールを 1 本置いています（TB-334、2026-12-10 に作成）。リポジトリの設定からは作られないので、作り直すときはこの節の値を使います。式にホスト名の条件がないので、同じゾーンの開発環境（`dev.tetraboard.net`）にも効きます。数える単位にホスト名を含まないので、同じ IP からの本番と開発の要求は同じ枠で数えます。サーバーの Worker の `tetraboard-dev.chaossi-lab.workers.dev` を直接呼ぶ API はゾーンの外なので効きません。

| 項目 | 値 |
| --- | --- |
| ruleset | `http_ratelimit` フェーズの entrypoint（ID `d0f8ff7a56574da68daa7fe3755558bc`） |
| ルール ID | `8acaf049ff4e4e76a7c06cbfa3644e25` |
| 式 | `(http.request.uri.path eq "/api/rooms") or (starts_with(http.request.uri.path, "/api/rooms/") and (ends_with(http.request.uri.path, "/players") or ends_with(http.request.uri.path, "/ws")))` |
| 数える単位（`characteristics`） | `ip.src`、`cf.colo.id` |
| 期間（`period`） | 10 秒 |
| 回数（`requests_per_period`） | 60 |
| ブロックの長さ（`mitigation_timeout`） | 10 秒 |
| 動作（`action`） | `block` |
| 応答 | 状態 429、`application/json`、本文 `{"error":"rate_limited"}` |

- 対象は `/api/rooms`（作成と公開ルームの一覧）、`/api/rooms/<ID>/players`（入室）、`/api/rooms/<ID>/ws`（WebSocket）です。Free プランではルールは 1 本だけで、式にメソッドを使えないので、`GET /api/rooms` も一緒に数えます。
- 計測（`/api/visits`、`/api/funnel-events`、`/api/client-errors` など）は対象にしていません。計測の送りすぎでルームの作成と接続が止まらないようにするためです。計測の守りは TB-340 で扱います。
- 応答を JSON にしているのは、Web の作成と入室が `rate_limited` を「しばらく待ってから、もう一度お試しください。」と表示するためです。既定の HTML の応答では汎用のエラーになります。
- 数はデータセンターごとに数え、正確ではありません。
- 作成後の確かめ: 1 台から並列 120 件の `POST /api/rooms` を送り、109 件が 429 になり、約 10 秒で解除されました。WebSocket の昇格の要求が数えられるかは未確認です。

外すときは、Cloudflare のダッシュボードの「セキュリティ → WAF → レート制限ルール」でこのルールを消すか、Cloudflare API で上の ruleset からこのルール ID を消します。

## 本番AIと4ゲーム同時公開

2026-11-11の開発者指示により、本番専用AI 4コンテナと4ゲームのレート戦を同時公開する構成です。本番の外部AIはレート戦だけで使い、通常ルーム・大会のCPU、ルール・時計・レート計算は変更しません。設定追加と実際の公開を区別し、以下の確認・承認が終わるまでmainへ取り込みません。

- AI Workerは `tetraboard-ai-prod`、各ゲームは `basic`・最大1台・アイドル停止11分です。アプリの `AI_GATEWAY` は本番AIだけへ接続します。`AI_RATED_ONLY` は本番true、開発false、未指定時は従来動作です。四人ゲームの応答期限は四人リバーシ10秒・四人将棋5秒、二人ゲームは5秒を上限に時計期限を優先します。
- 開発環境で4ゲームの冷起動、上限までの同時対局、取消・再接続・枠解放、終局・棋譜・レート保存、正常系で代替手が発生しないこと、AI障害時の代替手とレート対象外処理を確認します。各CPU設定・較正版・基準レートを固定し、特に四人将棋は人間混在試験の結果と開発者の採用判断を記録します。暫定値を確認なしに本番採用しません。
- `bun run check` と `bun run check:ai` に加え、`bun run --cwd packages/ai deploy:cloud:dry-run:production` と `bun run --cwd packages/ai verify:images` を成功させます。後者はDockerを使い、公開先へ接続せず1/4 CPU・1GiBメモリの4コンテナを一時起動します。4並列はエミュレーションの速度差を考慮して要求ごとに最大60秒で回収し、合法手と受付上限を確認します。Cloudflareでの期限内成功率、冷起動やディスク割当の保証ではありません。終了時はこの検証が作成したコンテナとイメージタグだけを回収します。
- develop向け実装PRの検証・承認・開発確認後、develop→mainのリリースPRへ対象SHA、全差分、マイグレーション一覧、検証対象・環境・結果・未確認事項を記載します。4ゲームすべての確認が完了するまで公開しません。コード・設定更新後は必須検証を再実行します。
- 公開前に本番の未適用migration、旧コードとの互換性、D1復元可能時点、Secret・CDトークンのWorkers/DO/Containers・レジストリ権限と、開発を含むアカウントの利用上限を確認します。開発のアカウント・棋譜・レートはコピーしません。実OAuth、ゲスト連携、既存棋譜、管理画面、端末操作の確認を自動テストの成功と混同しません。

公開日は運営者が決め、対局・大会が少ない時間を選びます。更新時の再接続を告知し、公開直後の確認担当を決めます。差分・検証結果への公開承認後、次の順で実施します。

1. 本番専用の32〜256文字ASCII乱数 `AI_SERVICE_TOKEN` を安全な保管先へ生成します。`apps/worker` の `wrangler secret put AI_SERVICE_TOKEN --env production` と、`packages/ai` の `wrangler secret put AI_SERVICE_TOKEN --config cloudflare/wrangler.jsonc --env production` に同じ値を非表示入力で登録します。新規AI Workerの作成や既存Workerの更新を伴うため、これも承認された公開準備操作として扱います。既存の認証Secret・開発AIのtokenは変更しません。
2. 認証付き公開確認のため、同じ値をGitHub Repository secret `AI_SERVICE_TOKEN_PRODUCTION` に登録します。これはアプリへ埋め込む値ではなく、Actionsの公開確認だけへ環境変数で渡します。値は引数・Git・PR・ログに出しません。
3. リリースPRをマージコミットで取り込みます。mainのCIの `checks` と `ai` の成功後、AIに関わる差分があれば先頭SHAを確認してAIをデプロイし、`bun run --cwd packages/ai verify:deployment production` で4エンジンの実着手・要求ID・版・profile・合法性を確認します。初回は起動を含む最大60秒、その後は実際の応答期限で全採用設定を照合します。ゲームごとの確認要求は1件ずつとし、4並列の負荷確認はCIの一時コンテナだけで行います。固定の非個人局面だけを送り、healthだけで成功としません。
4. AI公開確認が成功し、再度先頭SHAが一致する場合だけD1 migrationを適用します。適用後も先頭を確認し、アプリをデプロイします。AIとアプリは同じコミットのソースを使い、AIは更新前のアプリが使うAPI・profileも受理する互換更新とします。AI検証失敗時はDB更新・アプリ公開へ進みません。AIだけ公開済みの場合も自動削除・巻き戻しはしません。
5. 既存の `checkDeployment.ts` と、4ゲームの受付・着手・終局保存・レート反映、通常ルームの従来CPU、ログイン・既存棋譜・再接続を本番で確認します。ActionsのSHA、Worker版と結果をリリースPRへ記録します。

公開直後30分、翌日、1週間後にゲーム別の応答時間、タイムアウト・代替手、枠解放、保存待ち、コンテナ稼働時間と費用を確認します。4台を用意しても常時起動しません。メモリ・ディスクはアイドル中も割当分が課金され、月枠は開発環境と共有します。費用の過去条件はAIの測定記録を参照し、本番の実使用量は別途確認します。

レート結果の不整合・保存不能、または同じゲームで正常対局が連続して成立・進行できない場合は、そのゲームの受付停止PRをdevelop経由で作成します。共通障害は4ゲームを停止します。`MATCHMAKING_ENABLED`（四人リバーシ）、`FOUR_SHOGI_MATCHMAKING_ENABLED`、`SHOGI_MATCHMAKING_ENABLED`、`REVERSI_MATCHMAKING_ENABLED` の対象だけをfalseにします。AI接続・有効化設定・token・コンテナは残し、新規joinを拒否します。受付済み待機は既存の成立・取消・失効処理、成立済み局は終局・保存まで継続します。停止にもCI・承認・再デプロイが必要で、即時停止ではありません。復旧は互換性確認済みの修正・revert PRとし、DBの自動巻き戻しや未確認の旧版復元は行いません。

## 管理用の最終ログイン日時の初回配信

本番に 0071 対応版を配信すると、次に成功した通常の OAuth ログインから記録が始まります。開発者が適用日時（日本時間）を決め、旧版の運営お知らせで対象・目的・閲覧者・保持期間・既存同意の扱いと適用日時を先に告知します。リリース PR に告知 URL・掲載日時を記録し、掲載を確認して適用日時に達してから本番へのマージを承認します。ポリシーの文書版は 2026-12-02 です。

- 初回記録前と確認できた場合は、TB-264 を含む直前の Worker・Web に戻せます。
- 取得済みの日時を保持している場合や、記録の有無を確認できない場合は、2026-12-02 版で追加した説明を掲載したポリシーを表示し続けます。記録を止める必要がある場合は、収集だけを止めた前方修正版の Worker・Web を配信します。

どちらの場合も、適用済みの 0071、保存済みの日時、既存同意、TB-264 の退会処理を維持します。初回配信と復旧後は、`/privacy` に直接アクセスしたときの初期 HTML と、アプリ内リンクから遷移したときの表示を確認します。改定版を配信する場合は、両方で文書版・取得目的・管理者限定・最新 1 件の保持・退会時の削除を確認します。

## サポーターの条項と特定商取引法に基づく表記の初回配信

TB-191 で、規約・ポリシーを 2026-12-03 版に改め、`/commerce-disclosure` を加えました。申込みの受付は含みません。**ページの公開と販売の受付開始は、別々に開発者が承認します。** 販売条件と確かめることの正本は [サポーターの決済と契約](../specs/payments.md#公開と販売開始) です。

### ページの公開（受付は止めたまま）

本番への配信は、次がそろってから開発者が承認します。Stripe の審査の通過は、この公開の前提にしません。

- 事業者情報の示し方を開発者が確認している。氏名・所在地・電話番号は請求時に開示します。運営統括責任者などの氏名の公開を Stripe から求められた場合は、公開の前に開発者が扱いを決め、決まるまで配信しません。
- 開示の請求のメールを外部のアドレスから件名付きで送り、申込みの判断に間に合うように回答が届くことを開発者が確かめている。
- 保有個人データに関する照会に、既存の窓口で答えられることを開発者が確かめている（[保有個人データに関する照会](privacy.md#保有個人データに関する照会)）。
- 開発者が適用日時（日本時間）を決め、運営お知らせで改定の要旨、無料での利用は変わらないこと、2026-11-26 版への既存の同意を維持すること、適用日時を先に告知している。リリース PR に告知 URL と掲載日時を記録し、適用日時に達してから本番へのマージを承認する。
- 受付を止めたままである。購入の入口と Checkout の作成がなく、3文書の適用日時が告知と一致している。
- TB-266 の 2026-12-02 版をまだ配信していない場合は、同じ告知に両方の改定を並べるか、TB-266 を先に配信する。2026-12-03 版は 2026-12-02 版で追加した説明を含みます。

Stripe が審査のために誰でも読める URL を求める場合も、上の条件をそろえたうえで、開発者が審査用のページ公開を別に承認したときだけ配信します。開発環境の URL で審査を受けられるかは未確認です。使う場合は開発者が別に判断します。

配信後は、3文書それぞれに直接アクセスしたときの初期 HTML と、ロビーのフッターからアプリ内で遷移したときの表示で、版・改定日、本文、リンク、タブ名、「ロビーへ」の行き先（`/`）が一致することを確認します。公開ロビーの初期 HTML に3文書へのリンクがあることも確認します。同意版は変えていないので、既存の利用者が再確認なしで参加できることも確認します。

切り戻しは、同意版を変えていないため、直前の Worker・Web に戻せます。ただし TB-266 の最終ログイン日時を記録済みか不明な場合は、[最終ログイン日時の初回配信](#管理用の最終ログイン日時の初回配信)に従い、2026-12-02 版で追加した説明を表示し続ける版を選びます。

### 受付開始前の販売条件の改定（TB-290・TB-291）

**2026-12-09 に取りやめました**（Premium の凍結、[ADR 0025](../adr/0025-premium-freeze.md)）。2026-12-10 の配信と 2026-12-11 の適用は行いません。以下は取りやめ前の記録です。

開発者が、先に告知した日程の変更と3文書の改定を案内します。適用日時は 2026-12-11 0:00（日本時間）です。2026-12-10 の日中に改定版を含む `develop` を、受付を止めた状態で本番へ配信します。お知らせと文書の版・改定日、提示版の参照先、2026-11-26 版への既存の同意を照合します。受付は、改定の適用日時以降に下の条件を確かめ、開発者が承認してから始めます。

### 販売の受付開始（別の承認）

TB-191 の範囲ではありません。次をそろえてから、開発者が受付開始を別に承認します。

- Stripe Dashboard への特定商取引法に基づく表記の URL の登録、本番の価格・通貨・カードブランドの照合と、成功した支払いの領収メールの有効化を、開発者の承認を得てから行う。実際に領収メールを受信できることを確認する。
- Stripe の審査の結果。
- 実際の申込みを確定する画面の表示・訂正・中止、そこから特定商取引法に基づく表記への到達、購入前の契約条件の確認、Stripe への情報提供と国外での取扱いへの同意を別々に確認する（TB-194、TB-268）。
- 退会時の課金停止と返金（TB-269）、決済状態の同期（TB-193）。
- [販売開始前の確認](../specs/payments.md#販売を始める前に確かめること)を終え、受付開始を告知する。承認済みの本番提示版（`live-2026-12-11-v1` または新しい条件を反映した後継版）と3文書を照合してから、受付開始を別に承認する。

### 本番の受付の切り替え

本番の受付はコードの配信なしに、Worker の Secret だけで切り替えます。`SUPPORTER_CHECKOUT_ENABLED` は本番の `vars` に置かないので、通常の配信で受付の状態は変わりません。Secret の登録と削除は Worker の新しい版を作ります（[Wrangler の Secret コマンド](https://developers.cloudflare.com/workers/wrangler/commands/workers/#secret)）。登録は `mise exec -- bun run --cwd apps/worker wrangler secret put <名前> --env production`、削除は `secret delete` で、値は非表示入力にします。

| 名前 | 役割 |
| --- | --- |
| `STRIPE_SECRET_KEY`、`STRIPE_WEBHOOK_SECRET`、`PAYMENT_CORRELATION_SECRET` | 決済の接続。`PAYMENT_CORRELATION_SECRET` は本番専用の乱数で、使い始めたら変えません |
| `SUPPORTER_PORTAL_CONFIGURATION_ID`、`SUPPORTER_PORTAL_PAYMENT_METHOD_CONFIGURATION_ID` | カード変更の専用構成 |
| `SUPPORTER_CHECKOUT_OFFER_VERSION` | 承認済みの本番提示版（`live-2026-12-11-v1`）。未設定や未知の版なら受付を止めます |
| `SUPPORTER_LIVE_ACCOUNT_ID` | 設定されている間は、この内部 user.id の本人だけに受付を開きます。全員へ開くときに削除します |
| `SUPPORTER_CHECKOUT_ENABLED` | `true` のときだけ受付を開きます。止めるときは削除します |

1. 接続の Secret を登録し、[開発環境の Stripe Webhook](#開発環境の-stripe-webhook) の手順 3〜5 と同じ形で、本番の Worker・D1・Stripe アカウントを記録します（`--env production`）。記録の前に、本番 D1 の決済の表が空であることを確かめます。
2. 本人だけで確かめるときは、`SUPPORTER_LIVE_ACCOUNT_ID`、`SUPPORTER_CHECKOUT_OFFER_VERSION`、`SUPPORTER_CHECKOUT_ENABLED` の順に登録します。別の本人と未ログインの `/supporter` が受付停止の表示のままであることを確かめます。
3. 全員へ開くときは、開発者の承認を得て `SUPPORTER_LIVE_ACCOUNT_ID` を削除します。
4. 受付を止めるときは `SUPPORTER_CHECKOUT_ENABLED` を削除し、[Checkout の失効](#販売停止条件改定時の-checkout-の失効)を行います。既存契約の解約・退会・Webhook・照合は止まりません。

## Premium の凍結と再開

2026-12-09 から Premium の公開を凍結しています（[ADR 0025](../adr/0025-premium-freeze.md)）。本番と開発に出すのは、プライバシーポリシー 2026-12-09 版（X の説明を加えた版）と利用規約 2026-11-26 版だけです。`/supporter`、`/account/supporter`、`/commerce-disclosure` は 404 です。受付の Secret は登録しません。

凍結中に `develop` を本番へ出すときは、リリース PR で次を確かめます。

- `/terms` と `/privacy` の初回 HTML とアプリ内の表示で、版・改定日、本文、フッターのリンク（2 文書だけ）が一致する。
- `/commerce-disclosure`、`/supporter`、`/account/supporter` が 404 を返す。
- 凍結後に入った変更が `packages/protocol/src/privacy.ts` と `legalPages.ts` を変えていれば、版が上がっている。

凍結を解くときは、次の順に進めます。

1. 凍結の PR（ADR 0025 を加えた PR）を `git revert` します。凍結前の3文書（2026-12-11 版）、販売条件、`/supporter` と `/account/supporter` の画面は `b2dd2d08` の状態に戻ります。`packages/protocol` の `supporterPagesPublished` もなくなります。
2. 戻した3文書の版と「この版の適用時期」、販売条件（`packages/protocol/src/supporterSaleTerms.ts`）、本番の提示版（`apps/worker/src/adapters/payments/supporterOfferVersions.ts` の `live-…` と文書の版）、Stripe への提供同意の版を、新しい日付で作り直します。凍結中にプライバシーポリシーへ加えた変更（2026-12-09 版の X の説明など）が、戻した版に入っていることを照合します。
3. 仕様（[privacy.md](../specs/privacy.md)、[payments.md](../specs/payments.md)、[x-login.md](../specs/x-login.md)）とこの節の凍結の記述を外し、ADR に再開を書きます。
4. 3文書の改定、適用日時、受付開始の予定を告知し、適用日時の後に本番へ配信します。受付は [販売の受付開始](#販売の受付開始別の承認) と [本番の受付の切り替え](#本番の受付の切り替え) に従い、別に承認します。

## 管理ユーザー一覧の索引の配信と切り戻し

0072 は既存のユーザー行を読んで作成日順の索引を作ります。開発 D1 に Worker より先に適用し、適用時間、読み取り・書き込み行数、同時刻の他のリクエストの遅延やエラーをリリース PR に記録します。適用後、開発 D1 の統計を使って連携済み・未連携それぞれの先頭と続きの実クエリを確認し、4 通りの実行計画と `rows_read` を同じ PR に記録して、本番の適用時間帯を決めます。

一覧だけを切り戻す場合は 0072 の索引を残し、TB-266 と TB-264 を含む Worker・Web に戻せます。TB-266 と同時に初回配信した場合も、日時が記録済みか記録の有無が不明なら、2026-12-02 版のポリシー、保存済みの日時、2026-11-26 版への既存同意、TB-264 の退会処理を維持する版を選びます。該当する配信済みの版がなければ、これらを維持して一覧を取り除く前方修正版を配信します。復旧後のポリシーの確認は[最終ログイン日時の初回配信](#管理用の最終ログイン日時の初回配信)に従います。索引の撤去が必要な場合は、`user_admin_status_created_at_idx` だけを削除する前進 migration を追加します。

## ログイン方法の追加連携

Google Cloud の OAuth クライアントの「承認済みのリダイレクト URI」と Discord Developer Portal の OAuth2 の Redirects に、使用する環境の次の URI を追加します。通常ログイン・ゲスト登録・退会再認証で使う既存の `/api/auth/callback/…` も登録したままにします。

| 環境 | Google | Discord |
| --- | --- | --- |
| 開発 | `https://dev.tetraboard.net/api/account/login-providers/callback/google` | `https://dev.tetraboard.net/api/account/login-providers/callback/discord` |
| 本番 | `https://tetraboard.net/api/account/login-providers/callback/google` | `https://tetraboard.net/api/account/login-providers/callback/discord` |

ローカルで実認証を確認するときは同じパスを `http://localhost:5173` に登録します。環境の `APP_ORIGIN`、既存クライアントの ID・secret の組、登録 URI の一致を確認します。開発で両方向の追加、取消、使用中、ログアウト後の双方のログイン、退会時の両社解除を確認します。追加側の資格が失効したテスト用アカウントでは、その側でも認可を求め、取消後もログイン・記録が維持されることと、同じ資格を再認可してから退会が完了することを確かめてから本番に進みます。

D1 migration `0065_login_provider_links.sql`、`0066_deletion_provider_authorization.sql`、`0067_deletion_revocation_claims.sql`、`0068_oauth_revocation_order.sql`、`0069_oauth_write_boundary.sql`、`0070_deletion_source_seal.sql` を番号順に、Worker より先に適用します。適用前に次の読み取りで同一利用者・同一プロバイダーの重複グループ数を確認します。結果が 0 以外の場合は適用を止め、既存資格を個別に調査します。

```sql
SELECT COUNT(*) AS duplicate_groups
FROM (
  SELECT 1 FROM account
  WHERE providerId IN ('google', 'discord')
  GROUP BY userId, providerId HAVING COUNT(*) > 1
);
```

開発と本番の自動配信は、対象環境の未完了の解除ジョブのうち、元のプロバイダー資格と鍵付き照合値のどちらからも本人を照合できない件数を検査します。本番AIの更新前、D1 migrationの適用直前、Workerの配信直前に対象環境を再照会します。該当件数が0と確認できるまで新しい Worker の配信を保留し、照会に失敗した場合もその段階で停止します。該当があれば既存 Worker を動かしたまま元の退会経路で処理・調査し、古い認可手続きの最大寿命が過ぎてから同じ環境で0件を確認します。稼働中の全バージョンが順序照合に対応するまでは、どの退会が該当したかを完了後には識別できないため、解除資格が台帳に残っていない未完了ジョブと、直近10分に完了した退会も待機対象に含めます。この合計と本人を識別できない件数がともに0になってから配信を再実行します。migrationだけが済んで旧Workerが稼働している状態もこの条件に含みます。稼働中の全バージョンが `tb264-oauth-revocation-order-v2` を持つことを確認できた後も、本人を照合できない未完了ジョブは常に検査します。検査ログに残すのは集計件数だけです。

### 初回の配信と有効化

初回は新規書き込みを閉じて対応版を配信します。`0069` を適用した共有D1が、旧版からの通常新規登録と追加連携の確定も止めます。準備中に既存の Google／Discord アカウントへログインしたり、既存セッションで記録を読んだりすることはできます。配信後に新たな認可を始められる条件は環境ごとに確認します。100%への配信が表示された後もしばらくは、地点によって旧版が動くことがあります。[Cloudflare の配信仕様](https://developers.cloudflare.com/workers/versions-and-deployments/#default-behavior)

旧版の処理が最後に外部解除を送信し得た時点を特定し、その後に旧版・旧定期処理が動かず、送信中・結果不明の要求が新しい認可に影響しないことを確認します。配信タグ、1地点の疎通、10分の経過だけでは外部処理の終了を確認できません。確認手段がない場合は、書き込みを閉じた状態で調査を続けます。開放後は対象D1が記録した再開時刻より後に始まった認可を使用します。準備中に取得していたコードは新規登録・追加連携に使えません。

配信担当者は次の順序で初回の開放を行います。

1. 対象環境の自動配信で準備版が全トラフィックへ配信されたことを確認します。D1の段階は `preparing` です。この間も新Workerは既存の退会ジョブを処理します。旧Workerによる退会の新規受付はD1が拒否します。
2. 対象環境の `CLOUDFLARE_ACCOUNT_ID` と `CLOUDFLARE_API_TOKEN` を保護された端末で用意します。以下の `<環境>` には `development` または `production` を指定します。リポジトリのルートで `mise exec -- bun scripts/ci/oauthBoundary.ts inspect <環境> <確認ファイル>` を実行し、権限0600の新しいファイルに環境、対象DB、今回の切替を識別する `challenge` とD1の `now` を取得します。
3. 配信先、旧退会受付、旧解除の開始停止、送信済み要求の結果を運用記録と突き合わせます。条件がそろった後に取り直した確認ファイルで、`checkedAtMs` にその `now`、`record` に記録の参照先を設定します。`approved`、`preparationFullyDeployed`、`priorIntakeStopped`、`priorRevocationStartsStopped`、`externalRequestsAccountedFor` は確認できた項目のみ `true` とします。ファイルに資格や個人情報を書き込みません。
4. 確認時点とD1が観測した最後の旧解除の更新から、それぞれ10分以上経過した後、`mise exec -- bun scripts/ci/oauthBoundary.ts open <環境> <確認ファイル>` を実行します。D1は開放と同じ文で旧解除資格、実行中の占有、送信記録等を再検査します。照合に失敗した場合は閉じたまま原因を確認し、旧処理の再稼働などで証跡が失効した場合は確認をやり直します。開放後に新しく開始した通常登録と両方向の連携を確認します。

未使用のローカルD1で認証を試すときは、`mise exec -- bun run --cwd apps/worker db:migrate:local` の後、次のローカル専用コマンドで空のDBを開放できます。開発者の端末で実OAuthを試したことのあるDBや、古いWorkerを接続しているDBには使用しません。

```sh
mise exec -- bun run --cwd apps/worker wrangler d1 execute tetraboard-lobby-local --local --command "
  UPDATE oauth_write_boundary
  SET phase='open', opened_at_ms=CAST(unixepoch('now','subsec')*1000 AS INTEGER),
      database_id='00000000-0000-4000-8000-000000000001'
  WHERE id=1 AND phase='preparing' AND database_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM user)
    AND NOT EXISTS (SELECT 1 FROM deleted_accounts)
    AND NOT EXISTS (SELECT 1 FROM verification)
    AND NOT EXISTS (SELECT 1 FROM deletion_provider_releases)
  RETURNING 1 AS opened"
```

`opened=1` を確認してからローカルで認可を開始します。既存データを持つローカルDBは保持したまま、新しいローカル検証用ディレクトリを `--persist-to` で指定できます。その場合はmigration、開放、`wrangler dev` のすべてで同じディレクトリを使います。

### 追加連携を停止する場合

追加連携を止める場合は、対象環境の Worker 変数 `LOGIN_PROVIDER_LINKING_ENABLED` を文字列 `"false"` に設定した版を配信します。既定は有効です。停止時は追加の開始に503を返し、進行中の追加は同じ callback から `/account?linkResult=unavailable` へ戻します。Google／Discordの登録URIは残します。両方の通常ログインと一覧取得、同じ callback で受ける退会用の再認可、受付済みの退会ジョブの継続を開発環境で確認します。連携済みの資格、両社解除に対応する退会ジョブ、Google 認証を確認する管理認可を保つ版で修正・再配信します。複数連携が一度でも成立した環境では、単一資格を前提にした旧 Worker が管理権限と退会を正しく扱えません。まだ複数連携がない場合も、新版が受け付けた退会は単一プロバイダー分を含めて新しい解除台帳に記録されます。旧 Worker はその台帳を読めず、未解除のまま完了扱いにするため、新版で退会受付を始めた後は旧 Worker へ戻しません。D1 を巻き戻してアカウントや記録を失う操作は行いません。

## X でのログイン

X（TB-82）の判断は [ADR 0022](../adr/0022-x-login.md)、振る舞いは [X でのログインの仕様](../specs/x-login.md) にあります。X は、その環境の Worker に `X_CLIENT_ID` と `X_CLIENT_SECRET` の両方があるときだけ画面に出ます。どちらかがなければ出ません。

### X のアプリと callback

X Developer Portal のアプリは環境ごとに分けます。種類はウェブアプリ（機密クライアント）、OAuth 2.0、権限は読むだけ、メールの取得はオフ、スコープは `users.read tweet.read` です。callback に次の 2 つを登録します。

| 環境 | 通常ログイン・新規登録・ゲスト連携・退会の再認証 | ログイン方法の追加・退会の追加側の再認可 |
| --- | --- | --- |
| ローカル | `http://localhost:5173/api/auth/callback/twitter` | `http://localhost:5173/api/account/login-providers/callback/twitter` |
| 開発 | `https://dev.tetraboard.net/api/auth/callback/twitter` | `https://dev.tetraboard.net/api/account/login-providers/callback/twitter` |
| 本番 | `https://tetraboard.net/api/auth/callback/twitter` | `https://tetraboard.net/api/account/login-providers/callback/twitter` |

本番用のアプリはリリースの前に別に作り、本番の callback だけを登録します。

### secret の登録

値は 1Password の TetraBoard 保管庫の「TetraBoard - X OAuth」にあり、開発用は `dev` セクションの「X_CLIENT_ID（OAuth 2.0 Client ID）」と「X_CLIENT_SECRET（OAuth 2.0 Client Secret）」です。フィールドのラベルに括弧の説明が付いているため、`op://TetraBoard/TetraBoard - X OAuth/dev/X_CLIENT_ID` のようにラベルで書いた参照は読めません。値を会話、ログ、Git、シェルの履歴に残さないよう、次のように参照を確かめてから 1Password CLI で標準入力に渡します。

1. 各フィールドの参照を表示します。値は表示されません。

   ```sh
   op item get "TetraBoard - X OAuth" --vault TetraBoard --format json \
     | jq -r '.fields[] | [(.section.label // "-"), .label, .reference] | @tsv'
   ```

2. `dev` セクションの 2 行の参照（`op://.../dev/<フィールドID>` の形）を、下の `<X_CLIENT_ID の参照>` と `<X_CLIENT_SECRET の参照>` に入れます。

開発の Worker（`apps/worker` で実行）:

```sh
op read -n "<X_CLIENT_ID の参照>" | bunx wrangler secret put X_CLIENT_ID --env development
op read -n "<X_CLIENT_SECRET の参照>" | bunx wrangler secret put X_CLIENT_SECRET --env development
bunx wrangler secret list --env development
```

開発の Worker には、2026-12-09 にオーナーの依頼で両方を登録済みです。

ローカル（`apps/worker/.dev.vars` は追跡対象外）:

```sh
printf 'X_CLIENT_ID=%s\nX_CLIENT_SECRET=%s\n' \
  "$(op read -n '<X_CLIENT_ID の参照>')" \
  "$(op read -n '<X_CLIENT_SECRET の参照>')" >> apps/worker/.dev.vars
```

本番は、X の処理を含む版の配信、本番用アプリの callback、ポリシーと規約の改定の公開がそろってから、同じ形で本番用のセクションの参照を確かめ、`--env production` を指定して登録します。secret の登録は Worker の新しい版を作るので、本番デプロイと同じ承認と曜日の決まりに従います。

### 開発で確かめること

D1 の `0082_x_login_credentials.sql` を Worker より先に適用してから、secret を登録します。適用後も旧 Worker の Google・Discord 追加連携は、移行で作成する互換用の部分一意索引を使えます。確認の前と後に X Developer Console の Billing（使用量と残高）を開き、1 回あたりの実費を記録します。

1. 未ログインでログイン画面を開き、Google、X、Discord の順に縦 3 行で並ぶことを確かめる。
2. 「Xで続ける」で X の認可画面へ進み、スコープが読み取りだけ（メールを含まない）であることを確かめる。許可して初回設定へ進み、名前、ID、アイコンを設定して登録できることを確かめる。
3. ログアウトして、もう一度 X でログインし、同じアカウントに入ることを確かめる。
4. Billing で、2 と 3 の 2 回の認可でそれぞれ `users/me` が 1 回ずつ（同じ日なら重複の除外で 1 回分）課金されたこと、1 回あたりの金額を記録する。反映に時間がかかる場合は翌日にも確かめる。
5. Google で登録した別のアカウントのアカウント設定で「Xを連携する」を押し、Google の画面を経ずに X の画面へ進み、追加できることを確かめる。X で登録したアカウントから Google、Discord を追加できることも確かめる。
6. 2 で使った X を、5 とは別のアカウントに追加しようとして「使用中」の案内になることを確かめる。
7. X の認可画面で取り消して、ログイン画面とアカウント設定でそれぞれの案内が出ることを確かめる。
8. X で登録したテスト用のアカウントを退会し、X で再認証を求められること、退会が完了し、X の「連携しているアプリ」から TetraBoard が外れるか（取り消しの結果）を確かめる。Google で登録して X を追加したアカウントでも退会し、X の再認可を求められることを確かめる。
9. 管理画面の連携済みの一覧に X だけのアカウントが入り、最終ログイン日時が記録されることを確かめる。

### 残高と障害

- X の API は前払いのクレジット制で、残高が尽きると X でのログインと追加ができなくなります（[ADR 0022](../adr/0022-x-login.md)）。X だけで登録した人は、その間ログインできません。
- 本番では、X Developer Console の Billing で残高を定期的に見ます。自動の補充や残高の通知の機能があれば使います（あるかは未確認）。
- 残高切れが長引き、X のボタンを隠すと決めた場合は、本番の Worker から `X_CLIENT_SECRET` を消します（`bunx wrangler secret delete X_CLIENT_SECRET --env production`）。保存済みの X の資格と退会の取り消しは、secret を戻すまで止まります（退会は保留され、資格は失われません）。戻すときは上の手順で登録し直します。

## 開発環境の Stripe Webhook

1. `develop` にマージした後の通常の開発配信で、CI が開発 D1 に `0073_payments.sql` を適用したことを確認します。
2. 開発 Worker にだけ、sandbox の API 鍵を `STRIPE_SECRET_KEY`、開発専用の乱数を `PAYMENT_CORRELATION_SECRET` として登録します。sandbox の価格 ID は `wrangler.jsonc` の `env.development.vars.STRIPE_PRICE_ID` にあります。配信は設定ファイルの `vars` で上書きするので、ダッシュボードでは設定しません。本番の価格 ID は `env.production.vars.STRIPE_PRICE_ID` にあります。API 鍵が未設定の間は使われません。制限付きの API 鍵には、契約・請求書・価格に加え、アカウントの読み取り（`GET /v1/account`）の権限が要ります。Dashboard での権限の正確な名前は未確認です。
3. 運営者が、対象の Worker 名・D1・Stripe アカウントをそれぞれ確認し、開発環境の組み合わせであることを確かめます。開発 D1 の `payment_subscriptions`、`payment_accounts`、`payment_webhook_events` がすべて空であることも確認します。開発者の承認を受け、開発 Worker の `PAYMENT_ACCOUNT_SETUP_ID` に sandbox のアカウント ID `acct_1TbEGhGbboKpoPj5` を登録します。
4. Google 管理者セッションを使い、同一 Origin から `POST /api/admin/payments/stripe-account` に JSON 本文 `{ "accountId": "acct_1TbEGhGbboKpoPj5", "confirm": true }` を送ります。API がアカウント ID と価格のモードを照合して D1 に記録します。
5. 成功したら直ちに `mise exec -- bun run --cwd apps/worker wrangler secret delete PAYMENT_ACCOUNT_SETUP_ID --env development` で削除し、`mise exec -- bun run --cwd apps/worker wrangler secret list --env development` に名前が残っていないことを確かめます。Secret が残っている間は Webhook が503を返し、定期・管理照合も停止します。記録がない環境でも、設定済みの Webhook は受付を書き込まず503を返します。[Wrangler の Secret コマンド](https://developers.cloudflare.com/workers/wrangler/commands/workers/#secret-delete)
6. Stripe の sandbox で snapshot イベントの送信先に `https://tetraboard-dev.chaossi-lab.workers.dev/api/payments/stripe/webhook` を登録し（サーバーの Worker は `/api` を転送しないので、開発の公開 URL が `dev.tetraboard.net` になった後もこの URL で受けます）、API 版を `2026-11-18.endive` にします。次の7つを購読します。
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.paid`
   - `invoice.payment_failed`
   - `invoice.payment_action_required`

   エンドポイントの署名用秘密を開発 Worker にだけ `STRIPE_WEBHOOK_SECRET` として登録します。これは API 鍵とは別の値です。

7. Stripe の最終再試行が失敗したときは契約を解約するよう設定します。本番の設定は販売開始の承認時に別に行います。

## サポーター契約の開発サンドボックス試験

開発者が指定した専用アカウントで、開発 Worker の配信後に実施します。資格・販売条件の判定は[決済仕様](../specs/payments.md)に従います。

通常の開発配信では `SUPPORTER_CHECKOUT_ENABLED=false` が適用され、手動で開いていた限定受付も閉じます。試験中は配信時刻を担当者と調整します。配信後に開発者が再開を承認したら、指定本人（`SUPPORTER_SANDBOX_ACCOUNT_ID`）に限定して受付を有効にし、`SUPPORTER_CHECKOUT_OFFER_VERSION=sandbox-2026-12-11-v1` で受付開始前の販売条件と個別の提供同意を確認します。旧版は `sandbox-2026-12-06-v3`、`sandbox-2026-12-06-v2`、`sandbox-2026-12-03-v1` を指定して確認できます。未設定・未知の値は `sandbox-2026-12-03-v1` になります。同じ提示版に有効な申込があれば再開できます。進行中に別の版へ切り替えるとその申込は確認待ちになるため、切替前に進行中の試験を終えます。既に成立した申込は購入時の条件で扱います。

旧版を再開すると、確認画面はその版のサービス名と条件を表示します。3文書へのリンクは各文書の現行ページを開くため、そこで読める版が購入時の参照版と異なることがあります。たとえば v2 はポリシーの `2026-12-06`、v3 は同日に改名した `2026-12-06-r2` を参照します。

Hosted Checkout では、申込ボタン付近の確認文は Worker が提示版から渡し、商品見出しは固定 Price に紐づく Stripe Product の名前から表示されます。開発者は対象環境の Price と Product の対応を確認し、見出しをそろえる必要があれば、既存 Price を保ったまま Product の名称を「TetraBoard プレミアムサポーター」に変更します。共有する画面への影響と既存の試験を確認してから行い、既存 Session や申込・同意の記録は更新しません。本番の提示版と設定は販売開始時の別承認です。[Stripe の Checkout 移行ガイド](https://docs.stripe.com/payments/checkout/migration?locale=ja-JP#parameter-conversion)

1. 開発 D1 の migration、登録済みの Stripe アカウントとテストモードを確認します。TB-193 の登録と署名付き Webhook は再利用します。既存7イベントに `checkout.session.expired` を追加します。Stripe の公開情報に利用規約 URL を登録し、テスト用 Hosted Checkout で利用規約への同意を要求できることを確かめます。Worker の制限鍵には、従来の読取に加えて Checkout Session の作成・取得・一覧・明細・失効、契約の読取と期間末解約の更新、Portal 構成・支払方法構成の読取と Portal Session の発行に必要な権限を設定します。Dashboard の正確な権限名、設定変更や試験用 Customer・Test Clock の権限は開発者が確認します。試験専用データの用意と運営設定を購入者向けの鍵で行わないでください。[制限付き API キー](https://docs.stripe.com/keys/restricted-api-keys)
2. 専用 Portal 構成でカード変更を有効にします。カード以外の支払方法、通常解約、プラン・数量変更、休止、顧客情報の編集、請求履歴、共有ログインを無効にします。Portal の外の Stripe メールや請求書に自動で表示される契約管理リンクも確認し、必要ならサイトの管理画面へ向けます。Portal フローが変更するのは Customer の既定支払方法です。契約に固有の既定支払方法・決済元を持つ例を用意し、その契約のカードが更新されない経路を利用者に案内しないことを確かめます。[Portal のフロー](https://docs.stripe.com/customer-management/portal-deep-links)
   - 固定 SDK `stripe@23.2.0`・API `2026-11-18.endive` で専用構成を取得し、特に `features.subscription_pause.enabled` が明示的に `false` かを記録します。Stripe の公開応答例はこの項目を省いています。実際の応答で休止が無効と確認できない場合は、カード変更を表示・発行せず、通常解約が引き続き使えることを確かめます。保存するのは API 版と各機能の可否だけです。[構成オブジェクト](https://docs.stripe.com/api/customer_portal/configurations/object)・[Portal 設定](https://docs.stripe.com/customer-management/configure-portal)
3. 月額480円・JPY・カード、数量1、試験用の条件版と3文書の URL を確認して開発対象者だけに開きます。ゲスト・初回設定前・引き継ぎ確認待ち・退会者、確認を拒否した本人は進めず、通常の登録者は確認して進めることを試します。マイページでの通常解約は、新規受付を止めている間にも確認します。
4. 実際の Hosted Checkout の最終操作の直前を PC と狭幅で確認します。料金と自動更新、解約・退会・返金条件、承認された時期・特典、3文書へのリンク、訂正・中止の導線を、保存済みカードや有効なウォレットを含む経路ごとに確認します。テストカードの成功・認証中止・失敗、キャンセルから同じ Session の再開、別タブの同時申込、失効後の新しい申込を試します。購入済みの本人に別契約ができないことも確認します。購入画面の合流前は Worker の API で通せた区間と、TB-194 の画面合流後の確認を区別します。[テストカード](https://docs.stripe.com/testing)
5. 初回支払いからできた同一契約で更新を試します。専用 Customer のみを Test Clock に関連付け、次の請求と確定・決済まで段階的に進めます。各回で clock が ready に戻り、署名付きイベントが配送されるまで待ちます。別ケースで登録後の決済が失敗するテストカードを用い、前の支払い済み期限と最大24時間の猶予、再支払い成功、最終失敗の契約終了を確認します。全額相殺の更新では期限が延びません。カード変更の効果は次の請求が新カードで成功して確認できます。Test Clock は専用 Customer の作成時に指定します。この Customer を使うには専用 D1 の同一テスト本人に対応する決済アカウント行を用意し、専用 Customer と本人の照合を試験責任者が確認します。既存 Customer を後から時計に紐付けることはできません。共有データの設定を変えず、専用環境または実時間の試験を使います。[Test Clock の制約と操作](https://docs.stripe.com/billing/testing/test-clocks/api-advanced-usage)
6. サイト内の通常解約は、確認前の中止、確定操作の二重送信、応答を失ってから再訪、更新の前後を試します。サイト受付、Stripe の予約反映、支払済み特典の終了を別に記録します。期間末まで時計を進め、契約終了と以降の更新請求がないことを確認します。受付前に失敗した更新が予約反映後に成功したときは、対象の署名通知が未着でも、同じ環境・契約の支払履歴の照合で運営調査に載ることを確認します。管理者の全件照合と通知の再配送を重ねても、同じ請求は1件です。Stripe の仮想時刻に合わせて Worker の実時計が進むことはありません。実データの期限を照合し、期限境界の資格の判定には同じ期間を用いた固定時計テストを併記します。
7. 購入画面（TB-194）は、未ログインの状態から `/supporter` を開いて試験本人でログインする経路と、ゲストから連携して引き継ぎを確認する経路で、`/supporter` へ戻ることを確かめます。確認の段階で訂正・中止しても送信がないこと、Stripe の最終画面、成功と取消から `/account` へ戻った後の照合待ちと資格の表示、別の本人に切り替えたときに結果を表示しないことを確認します。`/account/supporter` と `/supporter` を直接開いて 200 と noindex になることも確かめます。以前の試験本人は Test Clock の支払い済み期限が残る場合があるので、新規申込には試験専用の別の本人を `SUPPORTER_SANDBOX_ACCOUNT_ID` に設定して使います。設定の変更は開発者の承認を得てから行います。新しいゲストを昇格させる経路は、試験本人の ID を前もって決められないため、隔離したローカル Worker を同じサンドボックスにつないで確かめます。
8. 各ケースで Stripe の実状態・請求額・定期明細の期間、Webhook のイベント種別と HTTP 応答、D1 の受付・申込・契約・再照合世代、本人 API の期限と状態を照合します。200のみでは成功と判定しません。記録するのは試験条件・時刻・件数・結果と未確認事項です。試験後は新規受付を閉じ、次の失効手順で open Session を処理し、専用テスト契約の停止と再照合を終えます。

### 退会時の課金停止と返金の確認

TB-269 を開発環境に配信し、対応する D1 migration と署名付き Webhook の設定を確認してから行います。同じ sandbox のアカウント・テストモード・価格と、開発専用の登録本人を使います。TB-268 の Checkout・Portal の試験と別の本人を用意し、両試験で同じ契約を操作しないでください。既存の8種に返金の `refund.created`、`refund.updated`、`refund.failed`、`charge.refunded` と請求項目の削除の `invoiceitem.deleted` を加え、13種を開発 Worker の署名付き送信先で受け取れることを確認します。Worker の制限鍵には、対象の Checkout の取得・失効、契約の取得・即時解約、請求書・請求明細・未請求の Invoice Item・Invoice Payment・PaymentIntent・Charge・Refund の読み取りと返金作成に必要な権限を用意します。

1. 成功用のテストカードで支払った会員を、支払確定の次の秒以降に退会させます。通常解約予約済みの契約でも行います。202 の受付直後に特典と申込が止まり、次の毎時実行を待たずに Stripe の契約が終了し、受付前の支払いへの返金が0円であることを確認します。未購入者は従来の退会受付票で削除・OAuth 解除の完了を確認します。
2. 別の本人で、Checkout の本人認証を退会の前に開始します。失効が先なら open が expired になり、請求は発生しません。決済が先に成立した場合は、Session、後着の契約、実際の入金を照合します。受付後の確定なら即時解約と全額返金を確認します。同秒で順序が不明なら、運営の確認前に自動返金がなく、受付票が処理中であることを確認します。結果不明の create は時間の経過だけで閉じません。
3. 受付後の480円の決済に120円の成功済み返金があるケースでは、残る360円だけが返金されることを確認します。別のケースで非同期返金用テストカードを使い、pending の間と課金停止が未確認の間は同じ受付票が processing、両方の成功と通常の削除完了後は complete になることを確認します。一度完了した受付に追加の対象決済を照合する場合と、成功済みの返金が後から failed になった場合を分け、再取得で processing に戻ることを確かめます。[Stripe の非同期返金テスト](https://docs.stripe.com/testing#refunds)
4. 応答喪失・429・一時的な 5xx は隔離した Worker の HTTP 境界で発生させます。実際の sandbox で Stripe 側の作成だけが成功した場合は、再実行する前に同じ環境の対象を再取得します。Webhook の再送・順不同と定期処理を重ね、返金成功額・契約の終了・元の受付票を照合します。復元試験は専用 D1 の複製に限定し、下の復元手順に従います。
5. 記録は基準コミット、試験の条件、受付・契約終了・決済確定・返金確認の順序、金額と件数、受付票の遷移に限ります。キー、本人情報、Stripe の生応答、Checkout URL、受付票の値は記録しません。Test Clock を使った場合、Stripe の仮想時刻と Worker の実時計の差を記録し、同秒や順序の決定的な検証は固定時計の統合試験で補います。

### 0077 適用後に配信を切り戻す場合

1. 影響がある環境の販売を閉じます。退会受付も保全できない場合は新規の退会受付を一時停止し、受付済みの処理と受付票の照会を継続します。販売を閉じた時点でも、発行済み Checkout、送信結果不明の操作、後着の支払・返金失敗は引き続き到着します。
2. 切り戻し候補が 0077 以降の D1 と同じ Stripe アカウント・モードで動作することを確認します。候補には、署名付き通知の受領と再配送、定期照合、既発行 Checkout の失効、契約停止、返金の送信結果確認、受付票の完了・再開、既存の削除と OAuth 解除を維持する版を選びます。0077 より前の Worker は物理削除済みの受付を返金保留中でも完了と表示します。互換版がない場合は、これらを維持して不具合を直した版を前方配信します。0077 と 0078 を含む適用済みスキーマ、受付票のハッシュ・元の受付時刻、停止・返金と運営判断の証跡を保持します。
3. 切替前後で元の退会受付ごとに要求世代と完了世代、未解決の申込・契約・請求・返金、引き継ぐ外部送信と未処理通知を照合します。結果不明の旧送信は同じ環境の Stripe で現況と成功額を確認します。受付済み通知と遅延・再配送分が同じ受付の照合へ届き、旧送信者から追加の操作が出ず、引き継ぎ先で再試行できることを確認します。D1 を入れ替える場合は[復元後の決済照合](#d1-復元後の決済の再照合)に従います。
4. 開発環境の元の受付票で、物理削除済みでも停止・返金が未確認なら処理中、両方の確認後に完了、後着の対象決済・返金失敗で再び処理中になることを検証します。受付の欠落、再配送先の不一致、二重送信、受付票の早期完了のいずれかがあれば、受付と販売の再開を保留し、互換版で再照合を続けます。

### 販売停止・条件改定時の Checkout の失効

書き込み先が通常稼働中の正しい D1 であることを確認し、新規受付を止めるか、承認済みの条件を切り替えます。運営者の同一 Origin の `POST /api/admin/payments/checkout/reconcile` へ `{"start":true,"purpose":"retire"}` を送り、続けて `{}` を `phase: "done"` まで送ります。対象を走査中にタイムアウトした場合は同じ操作を続けます。対象となる旧 open を Stripe で失効し、完了が先なら完了した契約・請求を照合します。実行中に到着した分は `{"start":true,"purpose":"retire","delta":true}` で前回上限を含む差分を走査します。検索結果ゼロで送信済みの申込を破棄せず、未解決の送信・重複・所属不明を調査します。

### 重複した申込・支払いの個別是正

1. 同一 Origin の管理者セッションで `POST /api/admin/payments/purchase-review` に `{"accountId":"対象の内部ID"}` を送ります。次ページの `nextAfter` を `after` に渡し、提示された世代までの全件を読みます。本人や Stripe の識別子は公開のチケットやログに載せません。
2. 元の申込、対象契約と請求、既に行った是正を運営が照合します。退会後の請求は同じ退会受付に引き渡し、TB-269 の担当が対象となる Charge と返金を判定します。通常解約に伴う請求の調査も、単独では返金を実行しません。
3. 個別の是正を終えた運営者が `POST /api/admin/payments/purchase-review/resolve` に対象の `accountId`、確認した整数の `generation`、`confirm: true` を送ります。409 の場合は一覧を取得し直して新しい証拠を調べます。運営確認の記録後も別の重複が見つかれば、追加申込は再び保留されます。

### 通常解約に重なった更新請求の返金

通常解約に重なった更新請求は、上の調査で元のサイト受付時刻、対象契約・価格、更新明細の対象期間の開始、元のカード決済の確定と返金の状態を同じ環境で確認します。受付時刻が次の更新日時より前で、次回分が確定していれば、既に成功した返金を差し引いた残額を運営の権限者が Stripe Dashboard で返金します。開始時刻や決済が判断できなければ調査を継続します。退会受付後の決済は退会の処理に渡します。

返金が成功したことと、対象契約が本来の期間末に終了して以降の請求が止まることを Stripe とサイトの照合で確かめます。反映が次の期間末にずれたときは、権限者が元の支払い済み期間の末日を根拠に停止を是正し、会員資格を照合します。確認した金額と時刻、運営判断、Stripe の処理結果は決済の証跡として非公開で保持します。

## D1 復元後の決済の再照合

1. 公開を止めたまま [退会の復元手順](privacy.md#障害復元時の-oauth-再開条件) に従います。決済を照合する前に削除台帳を戻し、退会の 0077・照合証跡の 0078・金色の枠の 0079・ヘッダー画像の 0080 を含む、この Worker が使用する migration を適用します。復元先を非公開のまま、固定した元DBから [金色の枠の設定](privacy.md#金色の枠の設定を引き継ぐ) と [ヘッダー画像の現行版・削除記録](privacy.md#プロフィールのヘッダー画像を引き継ぐ) を引き継ぎます。復元中も復元後も `PAYMENT_ACCOUNT_SETUP_ID` は設定しません。
2. 復元前にその環境で使っていた `PAYMENT_CORRELATION_SECRET` が設定されていることを、値を記録せずに確認します。復元先の D1 の `payment_stripe_accounts` の `account_id` と `livemode` が復元元の環境で使っていた Stripe アカウントとモードに一致することを確認します。記録がない場合や一致しない場合は消失の確認を行えず、公開を再開しません。復元元の記録を確認し、接続先から記録を作り直さないでください。
3. 復元先の Worker で Google 管理者セッションを使い、同一 Origin から `POST /api/admin/payments/reconcile` を実行します。先頭は JSON 本文を `{"phase":"stripe","after":null}` にします。全件照合は各呼び出しで、現在の鍵で取得した Stripe アカウント ID と価格のモードが D1 の記録と環境に一致する場合だけ進みます。不一致で409、接続先を確認できない場合は503を返します。どちらの場合も公開を止めたまま接続先の鍵・価格・モードを確認して設定を直し、カーソルを使わず最初の呼び出しからやり直します。成功した応答に `nextCursor` があれば、次のリクエストの JSON 本文にそのまま使います。`stripe` 段の後に `known` 段があり、`nextCursor` が `null` になれば両段の末尾です。
4. `summary.pending` が残る場合は、同じ Google 管理者セッションと同一 Origin から `POST /api/admin/payments/pending` で一覧を取得します。続きがあれば、JSON 本文を `{ "after": "<nextCursor>" }` にします。契約 ID をログや URL に載せません。
   - `last_error` が `auth` または `other` の契約は、設定や接続先を直して再照合します。エラーが空の契約は、定期処理による照合の続きと結果を確認します。定期処理の件数ログが `bindingMismatch` または `bindingUnavailable` を示す場合は Stripe の接続先を直します。接続先の確認に失敗した実行では、Webhook の受付済みの要求や定期照合のカーソルがそのまま残ります。
   - `last_error` が `missing` の契約は、運営者が Stripe Dashboard で、D1 に記録されたアカウントと同じモード（本番または sandbox）に該当する契約が存在しないことを確認します。以前の世代で確認済みの契約でも、照合待ちに戻った場合は今回の世代を確認します。確認後、`POST /api/admin/payments/subscriptions/missing` に JSON 本文 `{ "subscriptionId": "<契約 ID>", "confirm": true }` を指定し、1件ずつ実行します。
5. ヘッダー画像を含む会員特典の公開には、手順2・3で接続先の環境・アカウント・モードが一致し、全件照合の `stripe`・`known` 両段が完了して `nextCursor` が `null`、D1 全体の `summary.pending` と `summary.unmatchedOpen` がともに0であることが必要です。固定元または今回の照合で資格停止・終了が判明したヘッダーの対象者と旧画像 URL を、隔離内の確認用に保護して控えます。固定元と最新の契約の食い違い、照合未完、接続不能、資格を確定できない対象があれば隔離を維持し、原因を解消して再照合します。金色の枠の設定についても、アカウントごとの行の有無・`enabled`・保存時刻の不一致が0件で、退会者の設定行が残っていないことを確かめます。再試行や消失確認の後は照合と集計を確認します。終了済みを含むすべての `summary.unmatched` と消失確認済みの契約について、開発者が返金の要否を1件ずつ判断します。Checkout と解約受付も次の手順で照合します。
6. 退会受付時刻、元の同意・条件版、当時の環境・価格、すべての申込・解約送信履歴と後着の外部 ID、重複調査の証拠・運営の確認世代・退会後の請求と停止台帳の世代を固定した元 DB から復元します。退会ごとの課金停止・返金の作業、返金ごとの送信許可・応答不明・確認済みの実績、同秒に対する運営の判定根拠も引き継ぎます。退避時に送信済みだった操作は元の Stripe 環境で再取得し、再送前に成否と金額を照合します。Stripe にある契約だけから同意や退会受付時刻を補わないでください。復元中は購入・URL 再交付と通常解約の新規送信を止め、古い Worker からの HTTP の結果も取り込みます。
7. 書き込み境界が `restoring` で `OAUTH_WRITE_DB_ID` が復元先 D1 と一致したまま、同一 Origin の `POST /api/admin/payments/checkout/reconcile` に `{"start":true,"purpose":"restore","expireOpen":true}` を送ります。続きは `{}` を `phase: "done"` まで送り、`{"start":true,"purpose":"restore","expireOpen":true,"delta":true}` で走査中の差分を重ねます。同じ Stripe アカウント・モードの Checkout Session 一覧を状態で絞らず全ページ読み、申込 ID と本人の相関子を照合します。既知 ID も個別取得します。Stripe の一覧に `metadata` と `client_reference_id` の検索条件はありません。旧 open は失効させ、競合して完了したものは契約と支払を取得します。所属不明、送信結果不明、重複を調査し、空結果や冪等キーの期限だけで調査を終了しないでください。
8. 通常解約の受付も元の契約だけを取得し直し、実際の予約／終了と TB-193 の照合結果を確認します。退会後の結果は退会台帳と同じ本人の停止処理に渡します。復元目的の Checkout 照合は既知 Session の後、退会のある環境では `withdrawals` 段で元の受付ごとに停止・返金の現況を確認します。`phase: "done"` の後も `withdrawalHandoffs` が残る場合は、個別の未確定操作を調査してから差分照合をやり直します。元の Worker の送信を止め、退会・同意・申込・解約・送信の行が元 DB と一致したことを確認します。確認済みの最終同意が復元した本人・申込・契約・条件に対応し、受付後に支払われた定期更新が履歴から調査対象に戻ることを確かめます。手順5の資格照合と、手順7・8のうち `restoring` を必要とする照合・差分走査・証跡引き継ぎを済ませてから、[退会復元の手順6](privacy.md#復元時の操作)で OAuth を `reopen` します。公開経路は隔離したまま復元先だけを書き込み可能にして、契約の予約がまだならその受付を定期処理で再開します。未解決の申込や退会が残れば本人の新規受付は閉じたままです。`held`、`review`、`cancellationsPending`、`renewalsForReview`、`withdrawalHandoffs` と TB-193 の集計を確認し、担当者が各件の調査結果を確認します。退会ジョブと画像回収の後、同じ復元先で手順2〜5の接続先・資格の全件照合を再確認し、[ヘッダーの公開前確認](privacy.md#プロフィールのヘッダー画像を引き継ぐ)も完了した場合にだけ、外部からの公開経路を開きます。

## SvelteKit の画面の公開スイッチ

SvelteKit の画面（`apps/web-svelte`）のページは、全部を移し終えてから一度に本番へ出します（[ADR 0027](../adr/0027-keep-current-ui-on-sveltekit.md)）。それまで本番のスイッチはすべてオフです。仕組みは [設計文書の 15.](../design/sveltekit-frontend.md#15-tb-381-で作ったページの公開スイッチ2026-12-13) にあります。

- 全ページを出す: 全ページを開発環境で確かめた後、`apps/web-svelte/wrangler.jsonc` の `env.production.vars.PAGE_RELEASES` の `public`、`account`、`board` を同じ PR ですべて `true` にします。マージと本番へのデプロイは、平日の日中に、オーナーの承認を得て行います。入口の切り替え（TB-353）は、これより前の別の日に済ませておきます。
- 1 ページだけ戻す: 同じ変数の `withheldRoutes` にそのページのルート ID（`src/lib/routeGroups.ts` のキー）を足してデプロイします。そのページはサーバーの Worker へ渡り、React のページが返ります。
- まとまりを戻す: そのまとまりを `false` にしてデプロイします。
- 全部を戻す: 3 つのまとまりを `false` にしてデプロイするか、画面の Worker を `wrangler rollback` で前の版に戻します。
- Cloudflare のダッシュボードで変数を直接変えません。次のデプロイで `wrangler.jsonc` の値に戻ります。
