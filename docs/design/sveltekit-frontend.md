# 利用者向けの画面を SvelteKit で作り直す設計

利用者向けの画面（今の `apps/web`）を SvelteKit で作り直すときの、Worker の構成、ページごとの描画方式、移す順番、タスクの分け方をまとめます。決定の理由と却下した案は [ADR 0026](../adr/0026-sveltekit-client-worker.md) にあります。

- 状態: 提案（2026-12-11、TB-348）。ADR 0026 と一緒に承認を得ます。
- 対象は `develop` の 31585907 です。今の仕様の棚卸しは [docs/inventory/](../inventory/README.md) にあります。
- UI のデザインとページの構成はここでは決めません。中身は開発者が後で示します。この文書は、どのデザインになっても変わらない土台と、移し方だけを決めます。
- 「未確認」と書いた外部仕様は、実装の最初のタスクで確かめます。

## 前提（開発者の決定、2026-12-11）

- 画面だけを SvelteKit で作り直します。Tetra ID とモノレポ化は行いません。
- Worker は 2 つにします。サーバー（今の API、Durable Objects、WebSocket、cron）と、画面（SvelteKit、adapter-cloudflare）です。
- `@tetraboard/shogi-ui` などの React の UI パッケージは削除し、SvelteKit のプロジェクトの中にまとめます。
- 初回の JS の予算は上げません。新しい構成では今より小さい予算にします。
- 将棋と五目並べのロビーの大見出しはゲーム名だけにします。検索向けの文言は title、description、紹介の節に置きます。今の実装も大見出しはゲーム名です（`apps/web/src/features/lobby/LobbyGameTitle.tsx:29`）。新しい画面でもこれを 6 ゲームすべての決まりにします。

## 1. 今の初回の JS

### 測り方

- `apps/web` を `vite build` で作り、`initialJsBudget.ts` と同じ範囲を数えました。入口の chunk とその静的 import に、各ページのルートの chunk とその静的 import を足した範囲です（`apps/web/build/initialJsBudget.ts:47`）。圧縮は Brotli の品質 11 です。
- 合計は `initialJsBudget.ts` がビルドで出した値です。
- 内訳は、chunk ごとの Brotli 後の大きさを、その chunk の中のモジュールの大きさ（圧縮前の `renderedLength`）の比で分けた推定値です。分類はモジュールのパスで決めました。
  - React/ReactDOM: `react`、`react-dom`、`scheduler`、React Compiler の runtime。
  - react-router: `react-router` とその依存。
  - HeroUI: `@heroui/*`、`react-aria`、`react-stately`、`@internationalized/*`、`tailwind-variants`、`tailwind-merge` など HeroUI が引き込むもの。
  - zod: `zod`。
  - 共有の型: `packages/protocol` などのワークスペースのパッケージ。初回に入るのはほぼ `protocol` だけで、ゲームのルール本体（`packages/shogi` など）は四人将棋のルールページの 2 モジュールを除いて入りません。
  - 盤面 UI: `packages/shogi-ui`、`apps/web/src/features/room`、`features/board`、盤面の SVG の部品。
  - アプリ: それ以外の `apps/web/src`。
  - その他: Rolldown と Vite の runtime、`use-sync-external-store`。
- CSS は予算の対象外なので別に数えました。

### 結果（2026-12-11、単位は KiB）

| ページ | 合計 | 予算 | React/ReactDOM | react-router | HeroUI | zod | 共有の型 | 盤面 UI | アプリ | その他 |
| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| 総合ロビー | 271.4 | 305 | 65.1 | 24.2 | 74.7 | 19.9 | 15.5 | 1.5 | 69.5 | 1.0 |
| ゲームロビー（6 ゲーム） | 300.2〜300.6 | 335 | 65.1 | 24.2 | 80.7 | 19.9 | 15.7 | 1.7 | 91.8〜92.2 | 1.0 |
| 四人将棋のルール | 242.7 | 245 | 65.1 | 24.2 | 72.9 | 19.9 | 15.6 | 6.5 | 37.6 | 1.0 |
| ルーム | 231.2 | 240 | 65.1 | 24.2 | 71.5 | 19.9 | 14.4 | 4.6 | 30.4 | 1.0 |
| 練習対局 | 225.5 | 240 | 65.1 | 24.2 | 71.5 | 19.9 | 14.4 | 0.9 | 28.5 | 1.0 |
| 今日のパズル | 237.1 | 240 | 65.1 | 24.2 | 72.9 | 19.9 | 14.6 | 0.9 | 38.4 | 1.0 |
| 棋譜 | 231.3 | 240 | 65.1 | 24.2 | 71.5 | 19.9 | 14.4 | 3.8 | 31.4 | 1.0 |
| サポーター | 237.0 | 240 | 65.1 | 24.2 | 73.5 | 19.9 | 14.4 | 0.9 | 38.0 | 1.0 |

- CSS: 初回の CSS は全ページ共通の 1 ファイルで、展開後 281 KiB、Brotli 後 29.1 KiB です。Tailwind と HeroUI のスタイルが入っています。
- 盤面とゲームのルールは遅延読み込みなので、表の「ルーム」「練習対局」「棋譜」は盤面を除いた値です。盤面の chunk は別に読みます。

### 読み取れること

- React、react-router、HeroUI の 3 つで 161〜170 KiB あり、どのページでも初回の JS の 57〜71% を占めます。
- zod（19.9 KiB）と共有の型（14.4〜15.7 KiB）は、API の応答の検査のためにどのページにも入っています。
- アプリのコードは、ロビーで 92 KiB、ほかで 28〜38 KiB です。入口に、アカウント、通知、大会、バッジ、マッチングの Provider と API の呼び出しを全部載せているためです（`apps/web/src/main.tsx`、`apps/web/src/app/router.tsx`）。

### 新しい構成の予算の案

SvelteKit では、ページごとに、入口とそのページのノードが静的に読み込む JS を同じ方法（Brotli の品質 11）で数えます。

| ページの種類 | 今の予算 | 案 |
| --- | --: | --: |
| 公開ページ（総合ロビー、ゲームロビー、ルール、利用ガイド、規約、大会、掲示板、プレイヤー） | 245〜335 | 80 |
| アカウントなど、ログインして使うページ | 240 | 100 |
| 盤面のあるページ（ルーム、練習対局、棋譜、今日のパズル）。盤面とゲームのルールは遅延読み込みのまま除く | 240 | 120 |

- 根拠: Svelte はコンパイルされた部品の分だけを送るので、React、react-router、HeroUI の 161〜170 KiB に当たる固定の部分がほぼなくなります。今のアプリのコード（28〜92 KiB）と共有の型が残っても、公開ページは 80 KiB に収まる見込みです。
- Svelte の runtime と SvelteKit のクライアントの大きさは**未計測**です。最初のタスク（下の T1）で空のページを測り、この案より小さくできるなら小さい値で確定します。この案より上げることはしません。
- zod の扱い: 公開ページでは応答の検査を省くか、軽い読み込み方（`zod/mini` など、今の依存の中の入口）にします。どちらにするかは T1 で測ってから決めます。新しい依存は足しません。
- 今と同じく、予算を超えたらビルドを失敗させるプラグインを、SvelteKit の Vite の設定に入れます。

## 2. 2 Worker の構成

### 全体の形

```text
ブラウザ ──▶ 画面の Worker（tetraboard-web、SvelteKit）
              │  移したページ: SvelteKit が描画
              │  /_app/* など静的アセット: Worker を起動せずに配信
              │  それ以外: Service Binding で「そのまま」渡す
              ▼
            サーバーの Worker（tetraboard-2026、今の apps/worker）
              /api/*、WebSocket、/admin/*、/daily/:n/og.png、まだ移していない React のページ
              Durable Objects、cron、D1、R2、Analytics Engine
```

- 入口（`tetraboard.net`）は画面の Worker にします。
- 画面の Worker は、自分のルートにないリクエストを、URL もヘッダーも本文も変えずに `env.API.fetch(request)` でサーバーの Worker へ渡します。
- サーバーの Worker は、今と同じく URL のパスで API と画面を分けます（`apps/worker/src/worker.ts:117`）。Service Binding で来たリクエストの URL は `https://tetraboard.net/...` のままなので、`APP_ORIGIN` による転送、Origin の検査、Cookie の扱いは変わりません。
- 2 つの Worker の Service Binding は、画面からサーバーへの 1 方向だけにします。

### URL の振り分けの推奨: Service Binding

| 観点 | Service Binding（推奨） | Workers Routes のパス指定 |
| --- | --- | --- |
| 開発環境 | `workers.dev` の 1 つのホスト名で同一オリジンになる | `workers.dev` では Routes を使えない。開発用の独自ドメインが要る |
| 移行中の切り替え | 画面の Worker のコード（ルートの有無）で決まる。巻き戻しはデプロイ 1 回 | パスごとに Cloudflare の Routes の設定を変える |
| SSR から API を呼ぶ | 同じ Binding を使う | 別に Binding が要る |
| `/api/*` の課金 | 画面の Worker の 1 リクエスト。Binding 先は追加料金なし（下の「費用」） | サーバーの Worker の 1 リクエスト |
| `/api/*` の遅延 | 公式文書は「追加の遅延なし、同じスレッドで動く」としている | 画面の Worker を通らない |
| 障害の影響 | 画面の Worker が落ちると API も届かない | API は画面の Worker と独立 |

- 推奨は Service Binding です。開発環境を今のまま `workers.dev` で動かせること、移行中のページの切り替えと巻き戻しがコードで済むことが決め手です。
- 確認した公式文書（2026-12-11）:
  - Service Binding は「追加の遅延なし、既定で同じサーバーの同じスレッドで動く」。1 つのリクエストで呼べる Worker は 32 個まで（<https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/>）。
  - Service Binding で別の Worker へ送ったリクエストに追加のリクエスト料金はかからず、CPU 時間は両方の合計で数える。ただし旧料金の Bundled、Unbound のプランでは通常のリクエストと同じに数える（<https://developers.cloudflare.com/workers/platform/pricing/#service-bindings>）。アカウントが Standard の料金かは**未確認**です。
  - Routes は途中にワイルドカードを書けない。同じホスト名では Custom Domain より Routes が先に動く（<https://developers.cloudflare.com/workers/configuration/routing/routes/>）。
- **未確認**（T2 で開発環境で確かめる）:
  - Service Binding 越しに WebSocket の `Upgrade` を渡し、サーバーの Worker が返した 101 をそのまま返せるか。画面の Worker の実行時間や課金に影響しないか。
  - 渡したリクエストで `CF-Connecting-IP` などのヘッダーと `request.cf` が残るか。Better Auth の回数制限は IP のヘッダーを使います（[account-auth.md](../inventory/account-auth.md)）。
  - WebSocket を渡せない場合の代わり: 本番だけ `tetraboard.net/api/rooms/*` の Route をサーバーの Worker に向けます。開発環境は独自ドメインが要るので、開発者に相談します。

### SSR から API を呼ぶ方法

- SvelteKit の `load` からは、ブラウザと同じ `fetch("/api/...")` を使います。サーバーでは `hooks.server.ts` の `handleFetch` で `/api/` 宛てのリクエストを `env.API.fetch()` に置き換えます。同じコードがブラウザでもサーバーでも動き、API の型と検査は `@tetraboard/protocol` を共有します。
- RPC（`WorkerEntrypoint`）は使いません。サーバーの Worker の HTTP API がすでに外部の契約で、ブラウザも同じ API を使うからです。
- 公開ページの SSR は Cookie を付けずに公開の情報だけを読みます。ログイン状態は画面の中で取ります（下の「Cookie とセッション」）。こうすると、SSR の応答が利用者ごとに変わらず、セッションの延長の `Set-Cookie` を SSR の応答へ転記する処理も要りません。
- ローカル開発では Service Binding がないので、`handleFetch` は `http://127.0.0.1:8787`（`wrangler dev` のサーバーの Worker）へ送ります。ブラウザからの `/api` は、今と同じく Vite の proxy で渡します（`apps/web/vite.config.ts:56`）。
- 大会と掲示板の読み取りに今付けている 1.5 秒の期限（`readWithinDeadline`）は、SSR でも同じにします。期限を過ぎたら、本文なしの枠を返して画面の中で読み直します。

### Cookie と Better Auth のセッション

- 同一オリジンのままなので、Cookie の名前、属性、Better Auth の設定（`basePath: /api/auth`、`baseURL`、`trustedOrigins`）は変えません（[account-auth.md](../inventory/account-auth.md)）。
- ログイン、OAuth のコールバック、退会、ゲストの作成など Cookie を書く処理は、すべて `/api/*` でサーバーの Worker が行います。画面の Worker は Cookie を書きません。例外は下の計測用 Cookie です。
- 画面のログイン状態は、今と同じく `GET /api/account/session` で取ります（`apps/web/src/features/account/accountApi.ts:35`）。React のページと Svelte のページが同じ Cookie と同じ API を見るので、行き来してもログイン状態は保たれます。
- サーバーの Worker が応答の最後にまとめて付けるセッション延長の Cookie（`apps/worker/src/worker.ts:171`）は、画面の Worker がそのまま返すので変わりません。
- ログインが要るページの描画は、初めは画面の中で行います（下の表の CSR）。SSR で本人の情報を出したくなったら、そのページだけ Cookie を付けて呼び、`Set-Cookie` を転記します。

### WebSocket の行き先

- URL は今の `wss://tetraboard.net/api/rooms/<番号>/ws` のままです（[realtime.md](../inventory/realtime.md)）。画面の Worker が Service Binding でサーバーの Worker へ渡し、サーバーの Worker が `GameRoom` の Durable Object へ渡します。
- WebSocket の形、再接続、応答期限は変えません。ルームの画面を移すときも、通信の契約は今のまま使います。

### OGP、sitemap、robots、`generatePublicLobbies` の置き換え

今は HTML を 3 か所で作っています。ビルド時の生成（`apps/web/build/generatePublicLobbies.ts`）、Worker による `app.html` の書き換え（`apps/worker/src/publicAssets.ts:203`、`tournamentPages.ts`、`boardPages.ts`、`roomShareHtml.ts`、`matchSharing/`）、ブラウザでの meta の付け直し（`apps/web/src/seo/pageMetadata.ts`）です。新しい構成では SvelteKit の 1 か所にまとめます。

- title、description、canonical、robots、OGP、JSON-LD は、各ページの `load` が返す値から、共通のレイアウトの `<svelte:head>` で出します。SSR の HTML とブラウザでの画面遷移の両方を同じ部品で扱えます。
- 文言と構造化データの組み立ては、今 `packages/protocol` にあるもの（`tournamentPages.ts`、`boardPages.ts`、`roomSharing.ts`、`matchSharing.ts`、`structuredData.ts`）をそのまま使います。title の語順や別表記は README で決めた方針なので変えません（[seo-brand-legal.md](../inventory/seo-brand-legal.md)）。
- 検索の対象にするかどうかは、画面の Worker の実行時の変数 1 つ（`APP_ORIGIN` が `https://tetraboard.net` か）で決めます。今のビルド時の `VITE_SEARCH_INDEXABLE` と実行時の `APP_ORIGIN` の二重持ちをなくします。
- `robots.txt`、`/sitemap.xml`、`/sitemap-posts.xml` は SvelteKit の `+server.ts` で返します。静的な 9 件と大会、投稿は、今のサーバーの Worker の処理（`apps/worker/src/sitemap.ts`、`tournamentPages.ts:205`、`boardPages.ts:157`）と同じ内容を、API 経由で読んで組み立てます。サーバーに sitemap 用の読み取り API がなければ足します。
- 今日のパズルの共有画像 `/daily/:n/og.png` は R2 と画像の合成を使うので、サーバーの Worker に残します。画面の Worker はそのまま渡します。
- 固定の OGP 画像 7 枚は、今のファイルを SvelteKit の `static/` へ移します。作り直す手順と素材はリポジトリにありません（[findings.md](../inventory/findings.md)）。
- `generatePublicLobbies.ts`、`renderPublicLobby.tsx`、サーバーの Worker の HTML の書き換えは、対応するページを移し終えたら消します（下の T21）。

### 計測用 Cookie と訪問の目印

- 今は、サーバーの Worker が画面の HTML を返すときに、計測用 Cookie（`tetraboard-2026.analytics`）を発行し、`<meta name="tetraboard-visit">` を足しています（`apps/worker/src/usageEvents/visit.ts:63`、[admin-analytics.md](../inventory/admin-analytics.md)）。
- 新しい構成でも、HTML を返すのは画面の Worker の `handle` にします。同じ条件で Cookie と目印を付けます。判定の関数はサーバーの Worker から共有のパッケージへ移して、両方から使います。
- そのため、初めは事前生成のページも静的アセットにはせず、画面の Worker が返します（下の「描画方式」）。静的アセットとして返すと `handle` を通らず、Cookie を発行できないからです。
- 事前生成のページを Worker なしで配りたい場合は、Cookie の発行を `POST /api/visits` の応答へ移す必要があります。計測の仕様の変更なので、開発者の判断が要ります（最後の「未決」）。

### 静的アセット

- SvelteKit が出す `/_app/*`（ハッシュ付きの JS と CSS）、`static/` の画像、フォント、favicon は、Workers Static Assets で配ります。既定ではアセットが先に照合され、当たれば Worker を起動しません（<https://developers.cloudflare.com/workers/static-assets/routing/worker-script/>）。アセットへのリクエストは無料で上限もありません（<https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/>）。
- 今のサーバーの Worker は `run_worker_first: true`（`apps/worker/wrangler.jsonc:116`）なので、JS、CSS、画像のリクエストもすべて Worker を起動して課金の対象になっています。新しい構成では画面の静的アセットはこの対象から外れます。
- 画像の WebP への変換（`apps/web/build/webpAssets.ts`）、盤面のスクリーンショット、四人将棋の駒の画像は、SvelteKit の Vite の設定へ移します。
- 管理画面（`apps/admin`）の静的ファイルは、今と同じくサーバーの Worker のアセットに残します。

### wrangler の環境

| 項目 | ローカル | 開発 `development` | 本番 `production` |
| --- | --- | --- | --- |
| 画面の Worker の名前 | `vite dev` | `tetraboard-web-dev`（案） | `tetraboard-web`（案） |
| 公開 URL | `http://localhost:5173` | 画面の Worker の `workers.dev`、または開発用の独自ドメイン（未決） | `https://tetraboard.net` |
| Service Binding `API` | なし（`127.0.0.1:8787` へ） | `tetraboard-dev` | `tetraboard-2026` |
| サーバーの Worker | `wrangler dev`（8787） | `tetraboard-dev`。`APP_ORIGIN` を開発の公開 URL へ変える | `tetraboard-2026`。名前、D1、R2、Durable Object は変えない |

- 画面の Worker の `wrangler.jsonc` は、`main` に SvelteKit の出力、`assets` に出力のディレクトリと `ASSETS` の binding を書き、`services` に `API` を書きます。SvelteKit の公式文書は、Wrangler に代わる `cloudflare.config.ts` も案内しています（<https://svelte.dev/docs/kit/adapter-cloudflare>）。どちらを使うかは T1 で確かめます。サーバーの Worker と揃えて `wrangler.jsonc` にするのが第一案です。
- 画面の Worker が使う binding は `API` と `ASSETS` だけにします。D1、R2、Durable Object、Analytics Engine には直接触りません。データはすべてサーバーの API を通します。
- 開発環境の公開 URL が変わると、サーバーの Worker の `APP_ORIGIN`、Better Auth の `baseURL`、Google、Discord、X の OAuth のコールバック URL の登録、`scripts/checkDeployment.ts` の確認先、CI の `DEPLOY_URL`（`.github/workflows/ci.yml:172`）を変える必要があります。
- サーバーの Worker の `workers.dev` の URL（`tetraboard-dev.chaossi-lab.workers.dev`）を直接開いたときは、画面の Worker の URL へ転送します。本番は今の転送（`apps/worker/src/worker.ts:111`）がそのまま効きます。

### デプロイの順番と巻き戻し

- 通常のデプロイの順番: サーバーの Worker（migration の適用を含む）→ 画面の Worker。画面の Worker は新しい API を使うことがあるので、後に出します。API の変更は後方互換にし、古い画面の Worker が動いている間も壊れないようにします。
- 入口の切り替え（T5）は 1 回だけの作業です。手順の案:
  1. 画面の Worker を、すべてをサーバーへ渡すだけの状態で本番に出します（ページはまだ 1 つも描画しない）。この時点では入口ではありません。
  2. 平日の日中に、`tetraboard.net` の Custom Domain をサーバーの Worker から外し、画面の Worker に付けます。付け替えの間の空白の有無と、`wrangler deploy` での付け替えが可能かは**未確認**です。代わりに、同じホスト名で Custom Domain より先に動く Route（`tetraboard.net/*`）を画面の Worker に付ける方法もあります。この方法なら Custom Domain を外さずに済み、Route を消せば元に戻ります。どちらにするかは T5 の前に確かめます。
  3. `scripts/checkDeployment.ts` と手動の確認（ログイン、ルームの入室と WebSocket、レート戦の待機、大会の詳細）を行います。
- 巻き戻し:
  - ページ単位: 画面の Worker からそのページのルートを消してデプロイします。リクエストはサーバーの Worker へ渡り、React のページが返ります。React の側のページは、全部を移し終えるまで消しません。
  - 画面の Worker 全体: 入口を元に戻します（Custom Domain を戻すか、Route を消す）。サーバーの Worker は単独で今と同じに動きます。
  - 版の巻き戻し: それぞれの Worker で `wrangler rollback` を使えます。

### CI の変更点

- `checks` のジョブに、SvelteKit のアプリの型検査（`svelte-check`）、lint、単体テスト、ビルドと初回の JS の予算の確認を足します。ルートの `bun run check` に含めます。
- `deploy:dry-run` を画面の Worker の分も行います。
- `deploy` のジョブは、サーバーの Worker のデプロイの後に、画面の Worker のデプロイと確認を足します。
- 移行中は `apps/web` のビルドとテストも続けます。React のページはサーバーの Worker のアセットとして出し続けます（`scripts/buildAssets.ts`）。
- Svelte の部品のテストの方法（`bun test` で `.svelte` を読めるか、Vitest を足すか）は**未確認**です。新しい依存を足すなら、T1 で理由を添えて承認を得ます。テストの層の決まりは [docs/testing.md](../testing.md) に合わせて更新します。
- CI の目標の時間（[ADR 0008](../adr/0008-ci-single-job.md)）を超えないかを T1 で測ります。

### 費用

- リクエストの数は倍になりません。
  - 画面の HTML: 今もサーバーの Worker の 1 リクエストです。新しい構成でも画面の Worker の 1 リクエストです。SSR から API を呼ぶ分は Service Binding なので追加の料金はかかりません。
  - `/api/*` と WebSocket: 画面の Worker の 1 リクエストになり、渡した先のサーバーの Worker は数えられません。WebSocket は今と同じく `Upgrade` の 1 回だけを数えます。
  - JS、CSS、画像: 今は `run_worker_first: true` で 1 件ずつ数えています。新しい構成の画面のアセットは無料になり、むしろ減ります。
- CPU 時間は、SSR の分と、画面の Worker がリクエストを渡す分だけ増えます。リクエストを渡す処理は軽いので小さいと見込みますが、**未計測**です。T2 で開発環境の Workers の指標を見て確かめます。
- 料金（2026-12-11、<https://developers.cloudflare.com/workers/platform/pricing/>）: Workers Paid は月 5 ドルから。リクエストは月 1,000 万件まで含み、超えると 100 万件ごとに 0.30 ドル。CPU 時間は月 3,000 万ミリ秒まで含み、超えると 100 万ミリ秒ごとに 0.02 ドル。

## 3. ページごとの描画方式

- 事前生成: ビルド時に HTML を作ります。初めは静的アセットにはせず、画面の Worker が返します（上の「計測用 Cookie」）。中身が利用者で変わらないので、Worker のキャッシュにも載せられます。
- SSR: リクエストごとに画面の Worker が HTML を作ります。公開の情報だけを読みます。
- CSR: SSR では枠と meta だけを返し、中身は画面の中で描画します（SvelteKit の `ssr = false`、またはサーバーの `load` で meta だけを返す）。

| URL | 描画 | 理由 |
| --- | --- | --- |
| `/` | SSR | 検索の対象。見出し、紹介、ゲーム一覧を HTML に入れる。公開ルーム、最近の対局、本人のレートは画面の中で取る（今の初期 HTML も認証、ルーム一覧、ランキングを入れていない） |
| `/games/:gameId`（6 ゲーム） | SSR | 検索の対象。見出し（ゲーム名だけ）、紹介、よくある質問を HTML に入れる。ほかに何を HTML に入れるかはデザインで決める。公開ルームは画面の中で取る |
| `/games/four-shogi/rules`、`/how-to-play` | 事前生成 | 中身が固定。今もビルド時に本文入りの HTML を作っている |
| `/terms`、`/privacy` | 事前生成 | 中身が固定。今は Worker が全文を差し込んでいる |
| `/tournaments`、`/tournaments/:id` | SSR | 検索の対象で、中身が変わる。エントリーや待機は画面の中 |
| `/posts`、`/games/:gameId/posts` | SSR | 一覧の最初のページを HTML に入れる（今は noindex。対象にするかは今と同じ） |
| `/posts/:number` | SSR | 検索の対象。本文、返信、JSON-LD を HTML に入れる |
| `/daily`、`/daily/:number` | SSR（枠と meta）＋ CSR（盤面） | 共有の meta は SSR、解く画面は画面の中 |
| `/players/:profileId`、`/users/@:username` | SSR | 公開の情報だけ。今は noindex で、対象にするかは仕様の判断 |
| `/updates`、`/updates/:id` | SSR | 公開の情報だけ。今は noindex |
| `/matches/:matchId` | SSR（meta）＋ CSR（盤面と再生） | 共有の meta は SSR。再生は盤面と操作が中心 |
| `/rooms/:id` | SSR（meta）＋ CSR | 共有の meta だけ SSR。待機、対局、観戦は WebSocket で変わり続ける |
| `/games/:gameId/practice` | CSR | ブラウザの中だけで進む。検索の対象外 |
| `/account/matches/:matchId` | CSR | 本人だけ。盤面と再生が中心 |
| `/login`、`/account`、`/account/setup`、`/account/settings`、`/account/deletion` | CSR | 本人だけ。Cookie を付けた SSR は要らない |
| `/feedback` | CSR | 送信のフォームだけ |
| `/supporter`、`/account/supporter` | 移さない | 凍結中で 404（[ADR 0025](../adr/0025-premium-freeze.md)） |
| `/robots.txt`、`/sitemap.xml`、`/sitemap-posts.xml` | `+server.ts` | 上の「OGP、sitemap、robots」 |
| `/daily/:n/og.png`、`/admin/*`、`/api/*` | サーバーへ渡す | 画面の Worker では扱わない |

- 対局ルーム、練習対局、棋譜の再生、今日のパズルの盤面は CSR にします。中身が WebSocket やブラウザ内の CPU で変わり続け、検索の対象でもないからです。共有のための meta だけは SSR で返します。今の Worker による meta の差し込み（`apps/worker/src/roomShareHtml.ts`、`matchSharing/`）と同じ内容です。
- 盤面とゲームのルールは、今と同じくページごとに遅延読み込みにし、ほかのゲームの実装を読み込まないようにします（今の `apps/web/build/gameChunks.ts` の検査に当たるものを移します）。
- 末尾スラッシュと `/…/index.html` を正規 URL へ 308 で転送する決まり、未知の URL を 404 にする決まりは、画面の Worker の `handle` に移します。SvelteKit のルートの定義が URL の一覧の正本になり、今の `isSpaPath` との二重持ち（`apps/worker/src/publicAssets.ts:43`）がなくなります。

## 4. 移す順番

### 進め方

1. 土台: SvelteKit のアプリ、画面の Worker、CI、共通の殻（ヘッダー、フッター、ログイン状態、計測、SEO の部品）を作ります。この時点ではページを 1 つも描画せず、すべてをサーバーへ渡します。
2. 入口の切り替え: 本番の入口を画面の Worker にします。利用者から見た変化はありません。
3. 公開ページを移します。中身が固定のもの、検索の対象のもの、一覧の順です。
4. ログインして使うページを移します。
5. 盤面のあるページを、棋譜、今日のパズル、練習対局、ルームの順に移します。ルームを最後にします。
6. React の側とサーバーの HTML の処理を消します。

- ページの中身（UI のデザイン、構成）は開発者が後で示します。各ページのタスクは、そのページのデザインが出てから着手します。デザインが出るまでの間に、土台と入口の切り替えを済ませます。
- 1 つのページを移すタスクでは、次の 3 つを同じ PR で行います。
  - 画面の Worker にそのページのルートを足す。
  - React の側の、そのページへのリンクをページ全体の読み込み（`reloadDocument`）にし、React のルートを消す。React の画面の中で遷移すると、古い React のページが出てしまうためです。
  - サーバーの Worker の許可リストやその URL の HTML の書き換えのうち、使わなくなったものを消す。

### 並行期間の扱い

- **共通のヘッダー**: Svelte のページには Svelte で作ったヘッダーを置きます。React のページは今のヘッダーのままです。新しいデザインが出たら、Svelte の側だけに入れ、React の側は直しません。移行中は 2 つのヘッダーの見た目が違う期間があります。気になる差（ナビの項目と行き先）だけは揃えます。ヘッダーのリンクは、行き先が React か Svelte かによらず、通常のリンク（ページ全体の読み込み）にします。
- **ログイン状態**: 同じ Cookie と `GET /api/account/session` を両方が使うので、自動で揃います。ログイン、ログアウト、ゲストの作成の画面がどちらにあっても、行き来で状態は失われません。
- **Cloudflare Web Analytics**: Svelte のページにも同じトークンのビーコンを入れます（今は `apps/web/build/webAnalytics.ts:3`）。入れるのは本番だけで、画面の Worker の実行時の変数で決めます。React と Svelte の行き来はページ全体の読み込みなので、ページビューはそれぞれ 1 回ずつ数えられます。
- **Analytics Engine**: 画面から送る計測（`POST /api/visits`、`page_viewed` などの funnel のイベント、`/api/client-errors`）は、送り先と本文を変えずに Svelte の側へ移します。今の送り方は `apps/web/src/shared/visits.ts`、`apps/web/src/shared/funnelEvents.ts`、`apps/web/src/shared/clientErrors.ts` にあります。訪問の開始は起動時に 1 回だけ送る決まり（[ADR 0014](../adr/0014-visit-from-client.md)）なので、React と Svelte をまたいでも、それぞれの読み込みで 1 回ずつ送る今の振る舞いと同じです。
- **お知らせ、通知、バッジのトースト**: 初めのうちは React の側だけにあります。Svelte の側に移すまで、移したページでは出ません。どのページの移行に合わせて移すかは、デザインが出たときに決めます。

### 全部を移した後の削除

1. `packages/shogi-ui/src/shogiNotation.ts` を `packages/shogi` へ移します。`packages/daily-puzzle` の問題の生成がこれを使っているためです（`packages/daily-puzzle/package.json:28`）。
2. サーバーの Worker から、画面の HTML の処理を消します（`publicAssets.ts`、`htmlAssets.ts`、`loginProviderHtml.ts`、`roomShareHtml.ts`、`tournamentPages.ts`、`boardPages.ts` の HTML の部分、`sitemap.ts`）。`run_worker_first` と `assets` は管理画面の分だけにします。
3. `apps/web` と `packages/shogi-ui` を消します。ルートの `package.json` の `build` と `dev`、`scripts/buildAssets.ts`、CI の手順から外します。
4. `docs/architecture.md`、`docs/development.md`、`docs/testing.md`、`docs/runbooks/deploy.md`、`docs/runbooks/local-dev.md` を新しい構成に合わせます。
5. 管理画面（`apps/admin`）は React のまま残ります。React の依存を全部なくすかは未決です（最後の「未決」）。

## 5. タスクの一覧（案）

Notion にはまだ起票しません。承認後に起票し、起票したらこの節は消します（計画はリポジトリに置かない決まりのため）。1 タスク 1 PR の大きさにしています。

| # | タスク | 内容 | 依存 |
| --- | --- | --- | --- |
| T1 | SvelteKit のアプリの雛形 | 新しいアプリを作る（場所と名前は下の未決）。adapter-cloudflare、`wrangler.jsonc`（開発、本番）、Service Binding、すべてをサーバーへ渡す `handle`、初回の JS の予算のプラグイン、`bun run check` への組み込み。空のページの JS を測り、予算を確定する | ADR 0026 の承認 |
| T2 | 開発環境への配信と確認 | CI の dry-run と開発環境へのデプロイを足す。Service Binding 越しの WebSocket、ヘッダー、`Set-Cookie`、CPU 時間を確かめ、結果をこの文書に書く | T1 |
| T3 | 開発環境の公開 URL の切り替え | サーバーの Worker の `APP_ORIGIN`、OAuth のコールバック URL、確認スクリプト、CI の `DEPLOY_URL` を画面の Worker の URL に揃える | T2、開発者の判断 |
| T4 | 共通の殻 | レイアウト、ヘッダー、フッター、ログイン状態の取得、計測（ビーコン、訪問、funnel、エラー）、SEO の部品、計測用 Cookie と目印、末尾スラッシュと 404 の扱い。見た目は仮のもの | T1 |
| T5 | 本番の入口の切り替え | 画面の Worker を本番へ出し、`tetraboard.net` の入口にする。平日の日中に行う | T2、T3、T4 |
| T6 | 四人将棋のルールと利用ガイド | 事前生成のページ 2 つ | T5、デザイン |
| T7 | 利用規約とプライバシーポリシー | 事前生成のページ 2 つ | T5、デザイン |
| T8 | robots と sitemap | `+server.ts` に移し、サーバーの Worker と `generatePublicLobbies.ts` の該当部分を消す | T5 |
| T9 | 総合ロビー | `/` | T5、デザイン |
| T10 | ゲームロビーの共通部分 | 6 ゲームで共有する部品と 1 ゲーム目 | T9 |
| T11 | 残りのゲームロビー | 残りの 5 ゲーム。レート戦のダイアログを含む | T10 |
| T12 | 大会の一覧と詳細 | エントリー、待機、大会チャットを含む。大きければ一覧と詳細で分ける | T5、デザイン |
| T13 | 掲示板 | 一覧 2 つと投稿の詳細 | T5、デザイン |
| T14 | プレイヤーページとお知らせ | | T5、デザイン |
| T15 | ログインとアカウント | `/login`、`/account`、`/account/setup`。ゲストの作成とログイン方法の追加を含む | T5、デザイン |
| T16 | アカウント設定、退会、フィードバック | | T15 |
| T17 | 盤面の部品（将棋、四人将棋） | `packages/shogi-ui` に当たるものを Svelte で作る。棋譜の再生で使う | T5、デザイン |
| T18 | 盤面の部品（リバーシ 2 種、五目並べ 2 種） | | T17 |
| T19 | 棋譜と今日のパズル | `/matches/:id`、`/account/matches/:id`、`/daily` | T17、T18 |
| T20 | 練習対局 | 6 ゲームの CPU を Web Worker で動かす今の仕組みを移す | T19 |
| T21 | ルーム（殻と通信） | WebSocket の接続、再接続、待機、観戦、チャット | T20 |
| T22 | ルーム（対局と結果） | 6 ゲームの対局、結果、再戦、大会への導線。local-ai-widget の扱いもここで決める | T21 |
| T23 | サーバーの Worker の HTML の処理を消す | 上の「全部を移した後の削除」の 2 | T22 |
| T24 | `apps/web` と `packages/shogi-ui` を消す | 上の 1 と 3 | T23 |
| T25 | 文書の更新 | 上の 4。ADR 0026 を承認済みにし、この文書を仕様と構成の文書へ移す | T24 |

- T6〜T16 は、デザインが出た順に入れ替えてかまいません。ルーム（T21、T22）は最後にします。
- 各ページのタスクの受け入れ条件には、初回の JS の予算、title、canonical、robots、OGP が今と同じこと（変えるなら仕様の承認）、React の側のリンクの付け替えを入れます。

## 6. リスク

- **WebSocket と Service Binding**: Service Binding 越しの WebSocket の受け渡しは未確認です。渡せないと、本番だけ Route を使う構成になり、開発環境との差が生まれます。T2 で最初に確かめます。
- **入口の切り替え**: Custom Domain の付け替えに空白が出ると、短い間サイトに届かなくなります。T5 の前に、Route を使う方法と比べて確かめます。
- **IP のヘッダー**: Service Binding で `CF-Connecting-IP` が失われると、Better Auth の回数制限が全員で 1 つの枠になります。T2 で確かめます。
- **2 つのヘッダーの共存**: 移行中は React と Svelte で見た目の違うヘッダーが並びます。期間が長いほど利用者が混乱します。デザインが出てからの移行を、間を空けずに進める必要があります。
- **SEO の変化**: HTML の中身が変わると、検索の順位が動く可能性があります。title、canonical、構造化データは変えず、本文の変化はデザインの承認のときに確かめます。
- **local-ai-widget**: ルームを移すと動かなくなります（[cpu-ai-tools.md](../inventory/cpu-ai-tools.md)）。
- **テストの移し替え**: 今の `apps/web` の DOM のテスト（`test-dom`）は React に依存しています。ページを移すたびに、同じ振る舞いを Svelte の側のテストで確かめ直す必要があります（テストを消すときの決まり）。
- **依存の追加**: SvelteKit、Svelte、adapter-cloudflare、svelte-check と、必要ならテストの道具を足します。主要な依存技術の採用なので、ADR 0026 の承認に含めて判断してもらいます。

## 7. 未決（開発者に聞くこと）

1. **ADR 0026 の承認**: 0012 を置き換え、Service Binding で画面の Worker を入口にする構成でよいか。
2. **新しいアプリの場所と名前**: `apps/client`、`apps/web-svelte`、または移行後に `apps/web` の名前を引き継ぐ形のどれにするか。Worker の名前（`tetraboard-web`、`tetraboard-web-dev` の案）も含む。
3. **開発環境の公開 URL**: 画面の Worker の `workers.dev` にするか、開発用の独自ドメイン（例: `dev.tetraboard.net`）を用意するか。どちらでも OAuth のコールバック URL の登録を変える必要がある。
4. **計測用 Cookie の発行場所**: 事前生成のページを Worker なしの静的アセットで配るために、Cookie の発行を `POST /api/visits` の応答へ移すか。移さないなら、事前生成のページも画面の Worker が返す（この文書の第一案）。
5. **初回の JS の予算**: 公開ページ 80 KiB、ログインして使うページ 100 KiB、盤面のあるページ 120 KiB の案でよいか。T1 で測って小さくできれば小さくする前提。
6. **ページのデザインが出る順番**: どのページから出すか。土台（T1〜T5）はデザインを待たずに進めてよいか。
7. **管理画面**: `apps/admin` は React のまま残すか、これも作り直すか。残すなら React の依存はリポジトリに残る。
8. **local-ai-widget**: ルームを移した後も使い続けるか。続けるなら、依存している `aria-label` と URL の形を契約として残す。
9. **今は noindex のページ**: プレイヤーページ、お知らせ、掲示板の一覧を SSR にした後も noindex のままにするか（変えるなら仕様の承認）。
10. **料金のプラン**: アカウントが Workers の Standard の料金か（旧 Bundled、Unbound だと Service Binding のリクエストも数えられる）。
