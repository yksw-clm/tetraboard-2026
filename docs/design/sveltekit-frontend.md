# 利用者向けの画面を SvelteKit で作り直す設計

利用者向けの画面（今の `apps/web`）を SvelteKit で作り直すときの、Worker の構成、ページごとの描画方式、移す順番、タスクの分け方をまとめます。決定の理由と却下した案は [ADR 0026](../adr/0026-sveltekit-client-worker.md) と [ADR 0027](../adr/0027-keep-current-ui-on-sveltekit.md) にあります。

- 状態: 承認済み（2026-12-11）。ADR 0026 と一緒に承認されました。開発者の決定は最後の「決定済み（2026-12-11）」にあります。2026-12-15 に、見た目とページの構成を今のままにし、全部を移してから一度に本番へ出す決定（ADR 0027）に合わせて直しました。2026-12-12 のページの構成と 2026-12-13 の UI のモックの決定は、この決定で置き換えました。
- 対象は `develop` の 31585907 です。今の仕様の棚卸しは [docs/inventory/](../inventory/README.md) にあります。
- 見た目とページの構成（どの URL に何を置くか）は、今の React の画面（`apps/web`）が基準です（下の「3. ページごとの描画方式」）。
- 今日のパズル（`/daily`、`/daily/:number`、`/daily/:n/og.png`）は移しません（下の「今日のパズル」）。
- 「未確認」と書いた外部仕様は、実装の最初のタスクで確かめます。

## 前提（開発者の決定、2026-12-11）

- 画面だけを SvelteKit で作り直します。Tetra ID とモノレポ化は行いません。
- Worker は 2 つにします。サーバー（今の API、Durable Objects、WebSocket、cron）と、画面（SvelteKit、adapter-cloudflare）です。
- `@tetraboard/shogi-ui` などの React の UI パッケージは削除し、SvelteKit のプロジェクトの中にまとめます。
- 初回の JS の予算は上げません。新しい構成では今より小さい予算にします。
- ゲームページ（`/games/:gameId`）の大見出しはゲーム名だけにします。検索向けの文言は title、description、紹介の節に置きます。今の実装も大見出しはゲーム名です（`apps/web/src/features/lobby/LobbyGameTitle.tsx:29`）。新しい画面でもこれを 6 ゲームすべての決まりにします。
- 見た目もページの構成も今のまま移します（2026-12-15、ADR 0027）。UI の刷新は移行の後に改めて考えます。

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
| 盤面のあるページ（ルーム、練習対局、棋譜）。盤面とゲームのルールは遅延読み込みのまま除く | 240 | 120 |

- 根拠: Svelte はコンパイルされた部品の分だけを送るので、React、react-router、HeroUI の 161〜170 KiB に当たる固定の部分がほぼなくなります。今のアプリのコード（28〜92 KiB）と共有の型が残っても、公開ページは 80 KiB に収まる見込みです。
- T1 で空のページを測り、案のまま確定しました（最後の「T1 で確かめたこと」）。この予算より上げることはしません。
- zod の扱い: 公開ページでは応答の検査を省くか、軽い読み込み方（`zod/mini` など、今の依存の中の入口）にします。どちらにするかは、画面から初めて API の応答を読む T4 で測ってから決めます。新しい依存は足しません。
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
- 開発環境で確かめたこと（T2、2026-12-11）: WebSocket の `Upgrade` と 101、`CF-Connecting-IP` と `request.cf`、`Set-Cookie` は Service Binding 越しにそのまま届きます。画面の Worker の実行は 101 を返した時点で終わり、接続が続く間は動きません。結果の詳細は最後の「T2 で確かめたこと」にあります。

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
- 画面の Worker は `public` の `+server.ts` で `/robots.txt`、`/sitemap.xml`、`/sitemap-posts.xml` を返します。固定 9 件の日付は React 版と同じ `packages/protocol` のメタデータから取ります。
- 本番では Service Binding から `GET /api/sitemap/tournaments` と `GET /api/sitemap/posts` で公開対象の番号と最終更新時刻を読みます。大会が読めないときは固定 9 件だけを返し、投稿が読めないときは 503 を返します。
- 本番以外では robots に Sitemap 行を付けず、サイトマップは空、投稿のサイトマップは 404 にします。
- 今日のパズルの共有画像 `/daily/:n/og.png` は移しません（下の「今日のパズル」）。画面の Worker は自分のルートにないものとしてそのまま渡します。
- 固定の OGP 画像 7 枚は、今のファイルを SvelteKit の `static/` へ移します。作り直す手順と素材はリポジトリにありません（[findings.md](../inventory/findings.md)）。
- `generatePublicLobbies.ts`、`renderPublicLobby.tsx`、サーバーの Worker の HTML の書き換えは、対応するページを移し終えたら消します（T23）。

### 計測用 Cookie と訪問の目印

- 今は、サーバーの Worker が画面の HTML を返すときに、計測用 Cookie（`tetraboard-2026.analytics`）を発行し、`<meta name="tetraboard-visit">` を足しています（`apps/worker/src/usageEvents/visit.ts:63`、[admin-analytics.md](../inventory/admin-analytics.md)）。
- 新しい構成でも、HTML を返すのは画面の Worker の `handle` にします。同じ条件で Cookie と目印を付けます。判定の関数は `@tetraboard/protocol/visit-html`（`packages/protocol/src/visitHtml.ts`）に移し、両方の Worker から使います（T4）。
- そのため、初めは事前生成のページも静的アセットにはせず、画面の Worker が返します（下の「描画方式」）。静的アセットとして返すと `handle` を通らず、Cookie を発行できないからです。
- 事前生成のページを Worker なしで配りたい場合は、Cookie の発行を `POST /api/visits` の応答へ移す必要があります。計測の仕様の変更なので、開発者の判断が要ります。2026-12-11 の決定では移さず、第一案のままにしました（最後の「決定済み」）。

### 静的アセット

- SvelteKit が出す `/_app/*`（ハッシュ付きの JS と CSS）、`static/` の画像、フォント、favicon は、Workers Static Assets で配ります。既定ではアセットが先に照合され、当たれば Worker を起動しません（<https://developers.cloudflare.com/workers/static-assets/routing/worker-script/>）。アセットへのリクエストは無料で上限もありません（<https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/>）。
- 今のサーバーの Worker は `run_worker_first: true`（`apps/worker/wrangler.jsonc:116`）なので、JS、CSS、画像のリクエストもすべて Worker を起動して課金の対象になっています。新しい構成では画面の静的アセットはこの対象から外れます。
- 画像の WebP への変換（`apps/web/build/webpAssets.ts`）、盤面のスクリーンショット、四人将棋の駒の画像は、SvelteKit の Vite の設定へ移します。
- 管理画面（`apps/admin`）の静的ファイルは、今と同じくサーバーの Worker のアセットに残します。

### wrangler の環境

| 項目 | ローカル | 開発 `development` | 本番 `production` |
| --- | --- | --- | --- |
| 画面の Worker の名前 | `vite dev` | `tetraboard-web-dev`（案） | `tetraboard-web`（案） |
| 公開 URL | `http://localhost:5175` | `https://dev.tetraboard.net`（画面の Worker の Custom Domain） | `https://tetraboard.net` |
| Service Binding `API` | なし（`127.0.0.1:8787` へ） | `tetraboard-dev` | `tetraboard-2026` |
| サーバーの Worker | `wrangler dev`（8787） | `tetraboard-dev`。`APP_ORIGIN` を開発の公開 URL へ変える | `tetraboard-2026`。名前、D1、R2、Durable Object は変えない |

- 画面の Worker の設定は、サーバーの Worker と揃えて `wrangler.jsonc` にしました（`apps/web-svelte/wrangler.jsonc`）。`assets` の `ASSETS` の binding と、`services` の `API` を書きます。`main` と出力のディレクトリは adapter がビルドの時に決めます（最後の「T1 で確かめたこと」）。
- 画面の Worker が使う binding は `API` と `ASSETS` だけにします。D1、R2、Durable Object、Analytics Engine には直接触りません。データはすべてサーバーの API を通します。
- 開発環境の公開 URL が変わると、サーバーの Worker の `APP_ORIGIN`、Better Auth の `baseURL`、Google、Discord、X の OAuth のコールバック URL の登録、`scripts/checkDeployment.ts` の確認先、CI の `DEPLOY_URL`（`.github/workflows/ci.yml:172`）を変える必要があります。
- サーバーの Worker の `workers.dev` の URL（`tetraboard-dev.chaossi-lab.workers.dev`）を直接開いた画面は、`https://dev.tetraboard.net` へ転送します。`/api` と WebSocket は転送せずにそのまま受けます（Stripe の Webhook など、この URL を登録している外部の送り元があるため）。本番は今の転送（`apps/worker/src/worker.ts`）がそのまま効きます。

### デプロイの順番と巻き戻し

- 通常のデプロイの順番: サーバーの Worker（migration の適用を含む）→ 画面の Worker。画面の Worker は新しい API を使うことがあるので、後に出します。API の変更は後方互換にし、古い画面の Worker が動いている間も壊れないようにします。
- 入口の切り替え（T5）は 1 回だけの作業です。公開スイッチ（TB-381）ができたら、全ページを本番へ出すより前に、スイッチをすべてオフにしたまま行います。入口の切り替えと全ページの公開を同じ日に重ねないためです（2026-12-15、ADR 0027）。本番の作業なので、平日の日中に開発者の確認のうえで行います。手順の案:
  1. 画面の Worker を、すべてをサーバーへ渡すだけの状態（公開スイッチがすべてオフ）で本番に出します（ページはまだ 1 つも描画しない）。この時点では入口ではありません。
  2. 平日の日中に、`tetraboard.net` の Custom Domain をサーバーの Worker から外し、画面の Worker に付けます。付け替えの間の空白の有無と、`wrangler deploy` での付け替えが可能かは**未確認**です。代わりに、同じホスト名で Custom Domain より先に動く Route（`tetraboard.net/*`）を画面の Worker に付ける方法もあります。この方法なら Custom Domain を外さずに済み、Route を消せば元に戻ります。どちらにするかは T5 の前に確かめます。
  3. `scripts/checkDeployment.ts` と手動の確認（ログイン、ルームの入室と WebSocket、レート戦の待機、大会の詳細）を行います。
- 巻き戻し:
  - 全ページ、ページ単位: 公開スイッチをオフにします（下の「本番への出し方」）。画面の Worker からそのページのルートを消してデプロイしても同じです。どちらもリクエストはサーバーの Worker へ渡り、React のページが返ります。React の側のページは、全部を移し終えるまで消しません。
  - 画面の Worker 全体: 入口を元に戻します（Custom Domain を戻すか、Route を消す）。サーバーの Worker は単独で今と同じに動きます。
  - 版の巻き戻し: それぞれの Worker で `wrangler rollback` を使えます。

### CI の変更点

- `checks` のジョブに、SvelteKit のアプリの型検査（`svelte-check`）、lint、単体テスト、ビルドと初回の JS の予算の確認を足します。ルートの `bun run check` に含めます。
- `deploy:dry-run` を画面の Worker の分も行います。
- `deploy` のジョブは、サーバーの Worker のデプロイの後に、画面の Worker のデプロイと確認を足します。
- 移行中は `apps/web` のビルドとテストも続けます。React のページはサーバーの Worker のアセットとして出し続けます（`scripts/buildAssets.ts`）。
- Svelte の部品のテストの方法（`bun test` で `.svelte` を読めるか、Vitest を足すか）は**未確認**です。T1 では部品がないので決めていません。部品のテストが要るタスクで決め、テストの層の決まりは [docs/testing.md](../testing.md) に合わせて更新します。
- CI の時間（[ADR 0008](../adr/0008-ci-single-job.md)）: T1 の PR の `checks` は 4 分 29 秒で、直近の `develop` の 3 分 36 秒〜4 分 02 秒より少し長くなりました（1 回の比較）。

### 費用

- リクエストの数は倍になりません。
  - 画面の HTML: 今もサーバーの Worker の 1 リクエストです。新しい構成でも画面の Worker の 1 リクエストです。SSR から API を呼ぶ分は Service Binding なので追加の料金はかかりません。
  - `/api/*` と WebSocket: 画面の Worker の 1 リクエストになり、渡した先のサーバーの Worker は数えられません。WebSocket は今と同じく `Upgrade` の 1 回だけを数えます。
  - JS、CSS、画像: 今は `run_worker_first: true` で 1 件ずつ数えています。新しい構成の画面のアセットは無料になり、むしろ減ります。
- CPU 時間は、SSR の分と、画面の Worker がリクエストを渡す分だけ増えます。開発環境で測った、リクエストを渡す分の画面の Worker の CPU 時間は 1 回 0〜7 ms です（最後の「T2 で確かめたこと」）。
- 料金（2026-12-11、<https://developers.cloudflare.com/workers/platform/pricing/>）: Workers Paid は月 5 ドルから。リクエストは月 1,000 万件まで含み、超えると 100 万件ごとに 0.30 ドル。CPU 時間は月 3,000 万ミリ秒まで含み、超えると 100 万ミリ秒ごとに 0.02 ドル。

## 3. ページごとの描画方式

### 描画方式の種類

- 事前生成: ビルド時に HTML を作ります。初めは静的アセットにはせず、画面の Worker が返します（上の「計測用 Cookie」）。中身が利用者で変わらないので、Worker のキャッシュにも載せられます。
- SSR: リクエストごとに画面の Worker が HTML を作ります。公開の情報だけを読みます。
- CSR: SSR では枠と meta だけを返し、中身は画面の中で描画します（SvelteKit の `ssr = false`、またはサーバーの `load` で meta だけを返す）。

### ページの構成と見た目（2026-12-15、ADR 0027）

- URL と各ページの役割は今のままです。`/` は総合ロビーです。移すページの一覧は、今の React のルート（`apps/web/src/app/router.tsx`）と、サーバーの Worker が画面の HTML を返すパス（`apps/worker/src/publicAssets.ts:43` の `isSpaPath`）です。
- 見た目は今の React の画面に合わせます。文言、表示の条件、操作の振る舞いも今のままです。変えるときは、仕様の変更として開発者の承認を得ます。
- ページを移すタスクでは、同じ URL を React と Svelte で開き、PC とスマホの幅で見比べて違いがないことを確かめます。
- HeroUI の部品の振る舞い（ダイアログ、メニュー、タブなど）は Svelte で作り直します。HeroUI v3 の CSS（`@heroui/styles`）を Svelte の部品から使えるかは**未確認**です。共通の部品を今の見た目に作り直すタスクで最初に確かめ、使えなければ Tailwind で今の見た目を写します。
- 文字と画像も今と同じものを使います（`apps/web/src/shared/theme.css` のフォント、`apps/web/src/assets/` と `apps/web/public/assets/` の画像）。

### title、description、sitemap

- title、description、canonical、OGP、構造化データ、sitemap に載せる URL は今のままです（[seo-brand-legal.md](../inventory/seo-brand-legal.md)）。
- 今の初期 HTML（`apps/web/build/generatePublicLobbies.ts` とサーバーの Worker の書き換えが作るもの）にある本文とリンクは、同じ内容を SSR か事前生成の HTML に入れます。

### ページごとの描画方式

| URL | 描画 | 理由 |
| --- | --- | --- |
| `/` | SSR | 総合ロビー。検索の入口。今の初期 HTML にある内容を HTML に入れ、公開ルームなど変わり続けるものは画面の中で取る |
| `/games/:gameId`（6 ゲーム） | SSR | 検索の対象。見出し（ゲーム名だけ）、紹介、ルール、よくある質問を HTML に入れる。ルームの一覧は画面の中で取る。ランキングは今の初期 HTML と同じ扱いにする |
| `/games/four-shogi/rules`、`/how-to-play` | SSR（中身は固定） | adapter-cloudflare で事前生成すると静的アセットになり、計測用 Cookie と訪問の目印を付けるための `handle` を通らないため |
| `/terms`、`/privacy` | SSR（中身は固定） | 静的アセットにすると `hooks.server.ts` の `handle` を通らないため。計測用 Cookie と訪問の目印は共通の判定で両ページを対象外にする |
| `/tournaments`、`/tournaments/:id` | SSR | 検索の対象で、中身が変わる。エントリーや待機は画面の中 |
| `/posts`、`/games/:gameId/posts` | SSR | 一覧の最初のページを HTML に入れる（今は noindex。対象にするかは今と同じ） |
| `/posts/:number` | SSR | 検索の対象。本文、返信、JSON-LD を HTML に入れる |
| `/players/:profileId`、`/users/@:username` | SSR | 公開の情報だけ。今は noindex で、対象にするかは仕様の判断 |
| `/updates`、`/updates/:id` | SSR | 公開の情報だけ。今は noindex |
| `/matches/:matchId` | SSR（meta）＋ CSR（盤面と再生） | 共有の meta は SSR。再生は盤面と操作が中心 |
| `/rooms/:id` | SSR（meta）＋ CSR | 共有の meta だけ SSR。待機、対局、観戦は WebSocket で変わり続ける |
| `/games/:gameId/practice` | CSR | ゲームページから進む。ブラウザの中だけで進む。検索の対象外 |
| `/account/matches/:matchId` | CSR | 本人だけ。盤面と再生が中心 |
| `/login` | SSR（殻と確認中の表示）＋ CSR | 初回 HTML に訪問マーカーと索引除外を入れ、本人確認は起動後に行う |
| `/account/setup` | SSR（殻と確認中の表示）＋ CSR | 初回 HTML に訪問マーカーと索引除外を入れ、本人確認とプロフィール作成はブラウザーで行う |
| `/account`、`/account/settings`、`/account/deletion` | CSR | 本人だけ。Cookie を付けた SSR は要らない |
| `/feedback` | CSR | 送信のフォームだけ |
| `/supporter`、`/account/supporter` | 移さない | 凍結中で 404（[ADR 0025](../adr/0025-premium-freeze.md)） |
| `/robots.txt`、`/sitemap.xml`、`/sitemap-posts.xml` | `+server.ts` | 上の「OGP、sitemap、robots」と「title、description、sitemap」 |
| `/admin/*`、`/api/*` | サーバーへ渡す | 画面の Worker では扱わない |

- 対局ルーム、練習対局、棋譜の再生の盤面は CSR にします。中身が WebSocket やブラウザ内の CPU で変わり続け、検索の対象でもないからです。共有のための meta だけは SSR で返します。今の Worker による meta の差し込み（`apps/worker/src/roomShareHtml.ts`、`matchSharing/`）と同じ内容です。
- 盤面とゲームのルールは、今と同じくページごとに遅延読み込みにし、ほかのゲームの実装を読み込まないようにします（今の `apps/web/build/gameChunks.ts` の検査に当たるものを移します）。
- 末尾スラッシュと `/…/index.html` を正規 URL へ 308 で転送する決まり、未知の URL を 404 にする決まりは、画面の Worker の `handle` に移します。SvelteKit のルートの定義が URL の一覧の正本になり、今の `isSpaPath` との二重持ち（`apps/worker/src/publicAssets.ts:43`）がなくなります。

### 今日のパズル（移さない）

- 今日のパズル（`/daily`、`/daily/:number`、共有画像の `/daily/:n/og.png`）は移しません。2026-12-12 に開発者が、実装しないと判断しました。本番の `DAILY_PUZZLE_ENABLED` は `false` のままです。
- 今のまま React の側とサーバーの Worker でオフにしておきます。画面の Worker には `/daily` のルートを作らず、自分のルートにないものとしてサーバーの Worker へ渡します。
- 全部を移した後に、React の側の今日のパズルとサーバーの Worker の処理を消すかは、後で決めます（下の「全部を移した後の削除」）。

## 4. 移す順番

### 進め方（2026-12-15、ADR 0027）

1. 準備: SvelteKit のアプリ、画面の Worker、CI、共通の殻（ログイン状態、計測、SEO の部品）を作ります（T1〜T4）。この時点ではページを 1 つも描画せず、すべてをサーバーへ渡します。
2. 共通の部品と公開スイッチ:
   - モックに合わせて作った共通の部品、ヘッダー、フッター（TB-379、TB-380）を、今の React の画面の見た目に作り直します。
   - 公開スイッチ（TB-381、下の「本番への出し方」）を作ります。
   - モックのために足したサーバーの API（ゲームのお気に入り、仮の ID）を取り消します。
3. 入口の切り替え（T5）: 公開スイッチがすべてオフのまま、本番の入口を画面の Worker にします。利用者から見た変化はありません。平日の日中に開発者の確認のうえで行います（上の「デプロイの順番と巻き戻し」）。
4. 公開ページを移します。総合ロビー（`/`）、ゲームロビー、ルール、利用ガイド、規約、大会、掲示板、プレイヤー、お知らせ、robots と sitemap です。
5. ログインして使うページを移します。ログイン、プロフィールの作成、ゲストの記録の引き継ぎ、アカウント、アカウントの設定、退会、フィードバックです。
6. 盤面: 6 ゲームの盤と駒の部品を作ります。今の画像と見た目を使います。
7. 棋譜を移します。
8. 練習対局を移します。
9. ルームを移します。
10. 全ページの公開: 開発環境で全ページを確かめてから、本番の公開スイッチを一度にオンにします（下の「本番への出し方」）。
11. 後片付け: React の側とサーバーの HTML の処理を消します（下の「全部を移した後の削除」）。

- T1〜T25 は 2026-12-11 の分け方で、Notion の TB-349〜TB-373 です。2026-12-15 の組み直しは下の「5. タスク」にあります。
- 1 つのページを移すタスクでは、画面の Worker にそのページのルートを足し、公開スイッチの下に置きます。
- ページ単位でオフにしたページへ、Svelte の画面の中の遷移で入ると、オフにしても Svelte のページが出てしまいます。公開スイッチの側で防ぎます。ルートのレイアウトが止めたルートの一覧を画面に渡し、遷移の前に行き先が止めたルートならページ全体の読み込みに切り替えます（下の「15.」）。リンクをすべてページ全体の読み込みにする案は、今の画面の中の遷移がなくなるので採りません。
- React のルート、サーバーの Worker の許可リスト、その URL の HTML の書き換えは、スイッチをオフに戻したときの行き先なので、ページを移すタスクでは消しません。後片付けで消します。

### 本番への出し方（2026-12-15、ADR 0027）

- 全部のページを移し終えてから、一度に本番へ出します。
- それまで、本番の公開スイッチはすべてオフです。画面の Worker はすべてのページをサーバーの Worker へ渡し、利用者には今の React のページが返ります。開発環境ではすべてオンにして、移したページから順に確かめます。
- ページ単位でもスイッチを切れるようにします。公開した後に問題のあるページだけを React に戻すためです（上の「巻き戻し」）。
- 公開の日は、入口の切り替えと同じく平日の日中に、開発者の確認のうえで決めます。公開の前に、開発環境で全ページを PC とスマホの幅で React の画面と見比べ、`scripts/checkDeployment.ts` と手動の確認（ログイン、ルームの入室と WebSocket、レート戦の待機、大会の詳細）を行います。
- スイッチは画面の Worker の変数 `PAGE_RELEASES`（`wrangler.jsonc`）に持ち、切り替えには画面の Worker のデプロイが要ります。全ページの公開では、3 つのまとまり（`public`、`account`、`board`）を同じ PR で同時にオンにします（下の「15.」）。

### 移行中の扱い

- **本番**: 公開の日まで React のページだけが出ます。React と Svelte のページが本番で混ざるのは、公開の後にページ単位で巻き戻したときだけです。見た目が同じなので、そのときもヘッダーの違いは出ません。
- **開発環境**: 移したページ（Svelte）と、まだ移していないページ（React）が混ざります。行き来はページ全体の読み込みになります。
- **移行中の機能開発**: React の側で続けます（[ADR 0013](../adr/0013-lift-feature-freeze.md)）。まだ移していないページは、移すときに最新の React の画面を写します。すでに Svelte へ移したページを変えるタスクは、React と Svelte の両方を同じ PR で直します。
- **ログイン状態**: 同じ Cookie と `GET /api/account/session` を両方が使うので、自動で揃います。ログイン、ログアウト、ゲストの作成の画面がどちらにあっても、行き来で状態は失われません。
- **Cloudflare Web Analytics**: Svelte のページにも同じトークンのビーコンを入れます（今は `apps/web/build/webAnalytics.ts:3`）。入れるのは本番だけで、画面の Worker の実行時の変数で決めます。React と Svelte の行き来はページ全体の読み込みなので、ページビューはそれぞれ 1 回ずつ数えられます。
- **Analytics Engine**: 画面から送る計測（`POST /api/visits`、`page_viewed` などの funnel のイベント、`/api/client-errors`）は、送り先と本文を変えずに Svelte の側へ移します。今の送り方は `apps/web/src/shared/visits.ts`、`apps/web/src/shared/funnelEvents.ts`、`apps/web/src/shared/clientErrors.ts` にあります。訪問の開始は起動時に 1 回だけ送る決まり（[ADR 0014](../adr/0014-visit-from-client.md)）なので、React と Svelte をまたいでも、それぞれの読み込みで 1 回ずつ送る今の振る舞いと同じです。
- **お知らせ、通知、バッジのトースト**: 初めのうちは React の側だけにあります。今と同じものを Svelte の側にも作り、全ページの公開までに入れます。ヘッダーを今の見た目に作り直すタスクで、通知のベルと一緒に作ります。

### 全部を移した後の削除

1. `packages/shogi-ui/src/shogiNotation.ts` を `packages/shogi` へ移します。`packages/daily-puzzle` の問題の生成がこれを使っているためです（`packages/daily-puzzle/package.json:28`）。
2. サーバーの Worker から、画面の HTML の処理を消します（`publicAssets.ts`、`htmlAssets.ts`、`loginProviderHtml.ts`、`roomShareHtml.ts`、`tournamentPages.ts`、`boardPages.ts` の HTML の部分、`sitemap.ts`）。`run_worker_first` と `assets` は管理画面の分だけにします。
3. `apps/web` と `packages/shogi-ui` を消します。今日のパズルの React のページも一緒に消えるので、その前に、今日のパズルを消すか残すかを開発者が決めます（上の「今日のパズル」）。ルートの `package.json` の `build` と `dev`、`scripts/buildAssets.ts`、CI の手順から外します。
4. `docs/architecture.md`、`docs/development.md`、`docs/testing.md`、`docs/runbooks/deploy.md`、`docs/runbooks/local-dev.md` を新しい構成に合わせます。
5. 管理画面（`apps/admin`）は React のまま残ります。React の依存はリポジトリに残ります（最後の「決定済み」）。

## 5. タスク

タスクは Notion の「TetraBoardタスク管理」に TB-349〜TB-373 として起票済みで、2026-12-12 のページ構成の決定に合わせて、紹介ページ、ゲーム一覧、お気に入りの API、トレンドとおすすめの API のタスクを足しました。2026-12-13 に、モックと本番への出し方の決定に合わせて TB-378〜TB-383 を足し、TB-367 から今日のパズルを外しました。2026-12-15 に ADR 0027 に合わせて組み直し、紹介ページ、`/lobby`、`/games`、`/preferences`、トレンドとおすすめ、運営の投稿の固定のタスクを中止しました。Notion が正本です（計画はリポジトリに置かない決まりのため）。この文書の T1〜T25 の番号は、TB-349〜TB-373 の起票の元にした分け方です。

## 6. リスク

- **WebSocket と Service Binding**: 開発環境では Service Binding 越しに受け渡せることを確かめました（T2）。本番の負荷のもとでの振る舞いは、入口の切り替え（T5）の後に確かめます。
- **入口の切り替え**: Custom Domain の付け替えに空白が出ると、短い間サイトに届かなくなります。T5 の前に、Route を使う方法と比べて確かめます。
- **IP のヘッダー**: Service Binding で `CF-Connecting-IP` が失われると、Better Auth の回数制限が全員で 1 つの枠になります。開発環境では失われないことを確かめました（T2）。
- **一度に出す公開**: 公開の日に、全ページが React から Svelte に替わります。入口の切り替えを先に済ませ、公開の前に開発環境で全ページを確かめます。問題のあるページは、ページ単位のスイッチで React に戻します（「本番への出し方」）。
- **移行中の二重の作業**: すでに Svelte へ移したページに React の側で手を入れると、両方を直すことになります。公開までの期間が長いほど増えるので、移す作業は間を空けずに進めます。
- **SEO の変化**: HTML の組み立て方が変わると、検索の順位が動く可能性があります。URL、title、canonical、構造化データ、初期 HTML の本文は変えません。公開の後、Google Search Console で sitemap の読み取りの成功を確かめ、検索パフォーマンスで主なページの表示回数、クリック数、掲載順位を公開前の 4 週間と比べます。
- **local-ai-widget**: ルームを移すと動かなくなります（[cpu-ai-tools.md](../inventory/cpu-ai-tools.md)）。
- **テストの移し替え**: 今の `apps/web` の DOM のテスト（`test-dom`）は React に依存しています。ページを移すたびに、同じ振る舞いを Svelte の側のテストで確かめ直す必要があります（テストを消すときの決まり）。
- **依存の追加**: SvelteKit、Svelte、adapter-cloudflare、svelte-check と、必要ならテストの道具を足します。ADR 0026 の承認に含めて認められました（2026-12-11）。

## 7. 決定済み（2026-12-11）

開発者が、提案していた未決をすべて第一案どおりに決めました。

1. **ADR 0026**: 承認。0012 を置き換え、Service Binding `API` で画面の Worker を入口にします。
2. **新しいアプリの場所と名前**: 全部を移し終えたら `apps/web` の名前を引き継ぎます。移行中は `apps/web-svelte`（パッケージ名 `@tetraboard/web-svelte`）に置きます（下の「T1 で確かめたこと」）。Worker の名前は `tetraboard-web-dev`（開発）と `tetraboard-web`（本番）です。
3. **開発環境の公開 URL**: `dev.tetraboard.net`。開発の画面の Worker の Custom Domain にします（T3）。
4. **計測用 Cookie の発行場所**: 第一案のとおり、事前生成のページも画面の Worker が返し、`handle` で発行します。
5. **初回の JS の予算**: 公開ページ 80 KiB、ログインして使うページ 100 KiB、盤面のあるページ 120 KiB で確定しました。T1 で空のページを測った結果は下の「T1 で確かめたこと」にあります。
6. **ページのデザイン**: 開発者が後で示します。土台（T1〜T4）はデザインを待たずに進め、見た目は仮のものにします。2026-12-13 に UI のモックが基準になりましたが、2026-12-15 に今の React の画面を基準にすると決め直しました（ADR 0027）。
7. **管理画面**: `apps/admin` は React のまま残します。
8. **local-ai-widget、noindex のページ、料金のプラン**: ほかの未決と同じく第一案で進め、該当するタスク（ルームの移行、各ページの移行）で確かめます。
9. **React の UI パッケージ**: `@tetraboard/shogi-ui` などは最終的に消して SvelteKit のアプリの中にまとめます（全部を移した後）。

## 8. T1 で確かめたこと（2026-12-11、TB-349）

- 版: `@sveltejs/kit` 3.5、`svelte` 5.60、`@sveltejs/adapter-cloudflare` 9.1、`@sveltejs/vite-plugin-svelte` 7.3、`svelte-check` 4.7、`vite` 8、`wrangler` 4.162。
- **adapter の版**: adapter-cloudflare 10 は `wrangler.jsonc` を読まず、`cloudflare.config.ts` と、まだ rc の `@cloudflare/vite-plugin` 2 と `cf` の CLI が必須です。9 系は `wrangler.jsonc` を読み、`wrangler deploy` で出せるので、サーバーの Worker と揃えて 9 系にしました。10 系へ上げるかは、Cloudflare 側が正式版になってから判断します。
- **環境の選び方**: adapter 9 系は Cloudflare の Vite プラグインを使い、ビルドの時に環境を決めます。`CLOUDFLARE_ENV=development vite build` で出力した設定（`.svelte-kit/cloudflare/worker/wrangler.json`）を、`wrangler deploy` が `--env` なしで読みます（`apps/web-svelte/package.json` の `deploy:*`）。
- **binding の読み方**: SvelteKit 3 と adapter 9 系では `event.platform` が渡されません。`import { env } from "cloudflare:workers"` で `env.API` を読みます。
- **すべてを渡す処理**: `hooks.server.ts` の `handle` で、`event.route.id` が `null`（自分のルートにない）なら `env.API.fetch(event.request)` を返します。`event.request` は Worker が受け取った Request そのものです。
- **SvelteKit が handle より前に行う処理**:
  - Origin の検査（他サイトからのフォームの送信を 403 にする）は、本文のない POST なども対象にし、API へ渡すリクエストまで拒否します。設定 `csrf.trustedOrigins: ["*"]` で外し、同じ条件の検査を自分のルートの分だけ `handle` で行います（`src/lib/server/passThrough.ts`）。
  - `x-sveltekit-` で始まるクエリを 400 にし、`/__data.json` と `/__route.js` で終わるパスを自分の処理に使います。今のサーバーの Worker と React の画面はこの名前を使っていません。
- **ルートが 1 つもないと SvelteKit は動きません**。画面の Worker 自身の死活確認として `GET /_web/healthz` を置きました。ほかの URL はすべてサーバーの Worker へ渡ります。
- **静的アセット**: SvelteKit の出力は `/_app/*` です。今の React の画面のアセット（`/assets/*`、`/favicon.ico` など）とは重なりません。`static/` に置いたファイルは Worker より先に返るので、React の画面と同じパスのファイルは、そのページを移すまで置きません。
- **ローカル開発**: `bun run --cwd apps/web-svelte dev`（`http://localhost:5175`）。サーバーの Worker を `wrangler dev` で動かしておくと、wrangler の dev registry を通じて Service Binding がつながり、`/api/*` がサーバーの Worker へ届くことを確かめました。`vite preview` ではつながりませんでした（原因は未確認）。
- **空のページの初回の JS**: ルートのレイアウトと空のページだけで 28.92 KiB（Brotli 品質 11）です。SvelteKit が HTML で `modulepreload` する範囲（`vite preview` で返った HTML と一致）を数えました。
- **予算の確定**: 空のページで 29 KiB を使うので、公開ページの 80 KiB に残るのは約 51 KiB です。今の公開ページのアプリのコード（28〜92 KiB）と共有の型（14〜16 KiB）を考えると、80 KiB より小さくする余裕はありません。案の 80 / 100 / 120 KiB のまま確定しました。予算と、ルート ID からページの種類を決める規則は `apps/web-svelte/build/pageBudgets.ts`、ビルドで数えて超えたら失敗させるプラグインは `build/initialJsBudget.ts` です。
- **テスト**: 今は `.svelte` の部品がないので、Svelte の部品のテストの道具（Vitest など）は足していません。純粋な TypeScript の関数は `bun test` で確かめます。部品のテストが要るタスクで、道具を足すかを判断します。

## 9. T2 で確かめたこと（2026-12-11、TB-350）

画面の Worker（`tetraboard-web-dev`）を開発環境に出し、`https://tetraboard-web-dev.chaossi-lab.workers.dev` から確かめました。サーバーの Worker（`tetraboard-dev`）と画面の Worker の両方で `wrangler tail --format json` を取り、受け取ったリクエストと実行の記録を比べました。

- **すべてを渡す処理**: `/api/healthz` はサーバーの Worker の応答、`/` は React の画面の HTML（`text/html`）、`/_web/healthz` は画面の Worker 自身の応答が返ります。サーバーの Worker が受け取る URL のホスト名は画面の Worker のもの（`tetraboard-web-dev.chaossi-lab.workers.dev`）のままです。
- **WebSocket**: 画面の Worker 経由の `wss://…/api/rooms/<番号>/ws` に `101 Switching Protocols` が返りました。接続直後の `room.snapshot` と `room.chat.snapshot`、`room.auth` への `room.authenticated`、`room.ready.set` の後の `room.snapshot` が届き、35 秒つないだ後に 1000 で閉じました。接続の後のメッセージは、サーバーの Worker の Durable Object だけが受け、画面の Worker は動きません。
- **WebSocket の課金と実行時間**: 画面の Worker の実行は 101 を返した時点で終わります（35 秒の接続で、画面の Worker の実行時間は 0.66 秒、CPU 時間は 6〜7 ms）。接続している間、画面の Worker の実行時間は増えません。
- **IP と `request.cf`**: サーバーの Worker が受け取った `CF-Connecting-IP` と `X-Real-IP` は、送り元の IP と一致しました。`request.cf` は 30 項目（`colo`、`country`、`asn`、`clientTcpRtt`、`tlsVersion` など）があり、直接サーバーの Worker を開いたときと同じでした。`cf-ray` も同じ値で引き継がれます。
- **`Set-Cookie`**: ブラウザの User-Agent で `/` を開くと、サーバーの Worker が付けた計測用 Cookie（`tetraboard-2026.analytics`）がそのまま返りました。
- **CPU 時間**: リクエストを渡すだけの画面の Worker の CPU 時間は、`/api/healthz` で 0〜3 ms（起動直後の 1 回目は 3 ms、実行時間 0.42 秒）、WebSocket の Upgrade で 6〜7 ms でした。
- **CI とデプロイ**: `checks` で本番と開発の dry-run を行い、`develop` への push では、サーバーの Worker のデプロイの後に、画面の Worker を開発環境へ出して `apps/web-svelte/scripts/checkDeployment.ts` で確かめます。本番（`main`）では画面の Worker を出しません（T5 まで）。出す前に `scripts/verifyDeployConfig.ts` で、ビルドした設定の Worker の名前と `API` の行き先が環境と一致することを確かめます。
- **まだ確かめていないこと**: 画面の Worker のホスト名からの、Origin の検査があるサーバーの API（ルームの作成、ログインなど）。サーバーの Worker（開発）の `APP_ORIGIN` が `tetraboard-dev.chaossi-lab.workers.dev` のままなので、今は拒否されます。開発の公開 URL を揃える T3 で確かめます。確かめるために、開発環境にルーム 59497 を `tetraboard-dev` の URL から作りました。

## 10. T4 で作った共通の殻（2026-12-11、TB-352）

見た目は仮のものです。今の React の画面の見た目に合わせて差し替えます（ADR 0027）。

- **レイアウト**: `src/routes/+layout.svelte` に仮のヘッダーとフッター、`+error.svelte` に仮のエラーページを置きました。ヘッダーとフッターのリンクは `data-sveltekit-reload` で、ページ全体を読み込み直します。お知らせ、通知、バッジのトーストはまだ入れていません（「並行期間の扱い」）。
- **ログイン状態**: 画面の中で `GET /api/account/session` を読み、ヘッダーに名前（`/account` へ）か「ログイン」（`/login` へ）を出します（`src/lib/client/session.svelte.ts`）。
- **zod の扱い**: 殻は zod を使いません。ヘッダーに要る項目（`name`、`isGuest`、`profileCompleted`）だけを手で確かめます。`@tetraboard/protocol` のうち、殻が読むのは zod を読み込まない入口（`visits`、`visit-html`、`funnel-events`、`games`、`legal-pages`、`room-sharing`）と型だけです。ページで API の応答を検査するときに、zod か `zod/mini` かを、そのページの予算で測って決めます。
- **計測**:
  - 訪問（`POST /api/visits`）とエラー（`/api/client-errors`）は `src/hooks.client.ts` の `init` で、画面の起動ごとに 1 回始めます。funnel の `page_viewed` は、レイアウトの `afterNavigate` で画面の中の遷移のときだけ送ります。どれも `apps/web/src/shared` の送り方を移したもので、送り先と本文は変えていません。React の側を消すまでは、同じ送り方が 2 か所にあります。
  - ルームのページを移すときは、`page_viewed` のゲームに、読み込んだルームのゲームも使います（React の側と同じ）。
  - 訪問の目印（`<meta name="tetraboard-visit">`）は、レイアウトが 200 番台の応答（`page.status < 300`）で計測の対象のパスにだけ出します。計測用 Cookie は `handle` が `@tetraboard/protocol/visit-html` で同じ条件で発行します。
  - Cloudflare Web Analytics のビーコンは、`APP_ORIGIN` が `https://tetraboard.net` のときだけ、`handle` の `transformPageChunk` で `</head>` の前に入れます（トークンは React の側と同じ）。
- **SEO**: `src/lib/components/Seo.svelte` が title、description、canonical、robots、OGP と Twitter の card（`@tetraboard/protocol/room-sharing` の `openGraphTags`）を出します。公開 URL と検索の対象にするかは、ルートのレイアウトの `+layout.server.ts` が画面の Worker の変数 `APP_ORIGIN` から返します。本番以外では、すべての HTML に `X-Robots-Tag: noindex, follow` と `<meta name="robots" content="noindex, follow">` を付けます。開発環境の `APP_ORIGIN` は、T3 までは `https://tetraboard-web-dev.chaossi-lab.workers.dev` です。
- **末尾スラッシュと `/…/index.html`**: 画面の Worker のルートでは、末尾スラッシュを SvelteKit が 308 で外します（`Location` は相対の URL）。`/…/index.html` は `src/hooks.ts` の `reroute` でそのページのルートに当て、`handle` が正規の URL へ 308（絶対の URL、クエリを保つ）を返します。そのページが自分のルートになければ、元の URL のままサーバーの Worker へ渡ります。
- **404**: 自分のルートにない URL は、移行中はサーバーの Worker へ渡り、今と同じ 404 になります。自分のルートの中で見つからないもの（`error(404)`）は、仮のエラーページ（noindex）を返します。全部を移し終えたら、未知の URL を画面の Worker で 404 にします。
- **試しのページ**: `/_web/dev/shell`、`/_web/dev/shell/next`、`/_web/dev/not-found`。本番（`APP_ORIGIN` が本番）では `handle` がサーバーの Worker へ渡すので、今と同じ 404 になります。
- **初回の JS**: 殻を入れたページで 38.5 KiB（Brotli 品質 11）です。空のページ（28.9 KiB）から約 9.5 KiB 増えました。
- **ローカルで確かめたこと**: `vite dev` とサーバーの Worker の `wrangler dev` で、試しのページの title、canonical、robots、OGP、訪問の目印、計測用 Cookie と `Cache-Control: private`、`X-Robots-Tag`、末尾スラッシュと `/…/index.html` の 308、404 のページ、ヘッダーのログイン状態を確かめました。Chrome（headless）で、`/api/visits`、画面の中の遷移の後の `/api/funnel-events`、未処理の例外の後の `/api/client-errors` が送られることを確かめました。

## 11. T3 で揃えた開発環境の公開 URL（2026-12-11、TB-351）

- 開発環境の公開 URL を `https://dev.tetraboard.net` にしました。画面の Worker（`tetraboard-web-dev`）の Custom Domain で、`workers_dev` は外しました。
- サーバーの Worker（開発）の `APP_ORIGIN` を `https://dev.tetraboard.net` にしました。Better Auth の `baseURL` と `trustedOrigins`、Origin の検査、OAuth の callback の URL はこの値から決まります。
- 揃えたもの: React の開発ビルドの `VITE_PUBLIC_ORIGIN`（ルートの `build:development` と CI）、`scripts/checkDeployment.ts` の開発の公開 URL、CI の `DEPLOY_URL`、画面の Worker の公開確認の URL、サーバーの Worker の開発の noindex の判定、`apps/local-ai-widget` の対象の URL、`apps/player-bot` の README の例。
- サーバーの Worker の `tetraboard-dev.chaossi-lab.workers.dev` を直接開いた画面（`GET`、`HEAD`）は `https://dev.tetraboard.net` へ 308 で転送します。`/api` と WebSocket は転送しません。
- `dev.tetraboard.net` は本番と同じゾーンにあるので、ゾーンの設定（ルームの作成・入室・WebSocket のレート制限ルールなど。[デプロイと環境](../runbooks/deploy.md#cloudflare-のレート制限ルール)）が開発環境にも効きます。
- OAuth の callback として、開発者が Google、Discord、X の開発用のアプリに足す URL:

| プロバイダー | 足す URL |
| --- | --- |
| Google（承認済みのリダイレクト URI） | `https://dev.tetraboard.net/api/auth/callback/google`、`https://dev.tetraboard.net/api/account/login-providers/callback/google` |
| Discord（OAuth2 の Redirects） | `https://dev.tetraboard.net/api/auth/callback/discord`、`https://dev.tetraboard.net/api/account/login-providers/callback/discord` |
| X（開発用のアプリの callback） | `https://dev.tetraboard.net/api/auth/callback/twitter`、`https://dev.tetraboard.net/api/account/login-providers/callback/twitter` |

- 古い `https://tetraboard-dev.chaossi-lab.workers.dev/...` の callback は、画面の転送の後は使われません。消すかは開発者が決めます。
- CI の `deploy` の順番: サーバーの Worker のデプロイ → 画面の Worker のデプロイ → 両方の公開確認。開発の公開 URL が画面の Worker の Custom Domain になったので、サーバーの Worker の確認も画面の Worker を出した後に行います。

## 12. 共通の部品（TB-379、TB-389 で作り直し）

2026-12-15 に、今の React の画面の見た目とページ構成を保って移すことに決めました。TB-379 のモックを基準にした部品を置き換えました。

### CSS と文字

HeroUI v3 の `@heroui/styles` は React に依存しません。React 版の `heroui.css` と同じく、Tailwind v4 のテーマとユーティリティ、`tw-animate-css`、HeroUI のテーマと部品別の CSS を読みます。全体のリセットは読みません。`@tailwindcss/vite` が `@apply` を展開し、`src/lib/styles/global.css` の `@source "../.."` で `apps/web-svelte/src` を走査します。Svelte の部品にクラスを直接書くので、ブラウザーで React や `tailwind-variants` を読みません。

色、余白、角の丸み、影とフォントは React 版の `theme.css` に合わせます。本文は端末のフォントを使います。Google Sans は React 版と同じファイルを Vite で取り込み、移行中の `/assets/` の配信を変えません。TB-390 でヘッダーなどの移行を終え、モック用の CSS 変数を削除しました。

### 部品

`src/lib/components/ui/` に置き、開発用の `/_web/dev/components` で見本を確認できます。本番ではこの URL をサーバーの Worker に渡します。

| 用途                 | Svelte の部品                                                       | React 版の対応箇所                                                                         |
| -------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| ボタンと処理中表示   | `Button`、`Spinner`                                                 | `AppButton`、`AppButtonLink`、`AppPendingIndicator`                                        |
| 入力と選択           | `TextField`、`RadioGroup`、`Select`、`Switch`                       | `AppTextField`、`AppRadio`、`AppSelectTrigger` と `TimeControlSetting`、`ProfileSupporter` |
| 開閉と切り替え       | `Modal`、`Menu`、`Tabs`                                             | `AppDialog`、`BoardPostMenu` の Dropdown、`AppTabs`                                        |
| 補足表示と通知       | `Popover`、`Tooltip`、`Toast`                                       | `RoomStampPicker`、`RoomIdentityFields`、`AppToastRegion` の表示部分                       |
| 枠と見出し           | `PageContainer`、`Card`、`ActionCard`、`SectionHeading`、`Skeleton` | `appPageWidthClasses`、`AppCard`、`AppActionCard`、`AppSectionHeading`、`AppSkeleton`      |
| アイコンとプレイヤー | `Icon`、`Avatar`、`PlayerCard`、`Badge`、`Chip`                     | `AppIcon`、`AppAvatar`、`PlayerCardView` の枠と接続表示、`PlayerReadyBadge`                |
| ゲームと対局種別     | `GameBadge`、`MatchKindBadge`                                       | 同名の部品                                                                                 |

ダイアログは `<dialog>` の `showModal()` を使い、処理中と閉じる操作を許可していないときは Esc と背景クリックを無効にします。メニューと選択欄は内部の `Popup` で Popover API を使います。開くと有効な項目にフォーカスし、Esc で呼び出し元に戻します。フォーカス先の選択と閉じられる条件は `test/focus.test.ts` で検査します。

### 初回の JS

TB-389 時点の Brotli 品質 11 で、部品の見本は 56.84 KiB、殻だけの `/_web/dev/shell` は 47.42 KiB です。どちらも公開ページの予算 80 KiB に収まります。

## 14. ヘッダー、フッター、通知とトースト（TB-380、TB-390 で作り直し）

2026-12-15 の決定に合わせて、React 版の総合ロビーと同じ構成にしました。移行中は `data-sveltekit-reload` でページ全体を読み込み直します。

- 各ページの `load` が `shell` を返し、ルートのレイアウトが `page.data.shell` からホームリンクの読み上げ名、設定画面のテーマ、背景、フッターの有無を決めます。型と既定値は `src/lib/pageShell.ts` にあります。
- `shell.initialNavigation` にゲーム ID を指定すると、起動前はそのゲームへのリンクを含む簡易ナビを表示し、起動後に共通ヘッダーへ切り替えます。ページ内で `<main>` を描画する場合は `shell.ownMain` を `true` にします。
- フッターは既定では表示しません。レイアウトで表示する場合は `shell: { footer: true }` を指定します。移行中は `/_web/dev/shell` で表示を確認できます。
- `SiteHeader.svelte` と `BrandLogo.svelte` は React 版の `AppHeader` と `HeaderBrand` に対応します。最大幅は 1148px、最小の高さは 68px、幅 767px 以下では 60px です。開催中の大会、アカウント、通知のベル、表示・サウンド設定を置きます。
- `SiteNavigation.svelte` は `navigation.ts` からホーム、掲示板、直近のゲームを受け取ります。幅 767px 以下ではアカウントを加えた 4 項目を画面下部に固定します。練習、ルーム、棋譜ではナビを出しません。直近のゲームは React 版と同じ `tetraboard:last-lobby-game` に保存します。
- `games.ts` は `@tetraboard/protocol/games` のゲーム定義に、React 版の `LobbyBoardPreview` と同じ盤面画像と寸法を合わせます。五目並べと四人五目並べは同じ WebP を使います。
- `SiteFooter.svelte` は総合ロビーの `LobbyFooter` と同じく、不具合・ご意見、お知らせ、`publicLegalPages` のリンク、著作権表示を出します。
- `NotificationBell.svelte` と `notificationCenter.ts` は、画面が見えている間に 30 秒間隔で未読を確認します。最初の一覧と一緒に `NotificationDialog.svelte` を遅延読み込みします。本人ごとに一覧と既読を保持し、詳細を開いたときはその番号、一括既読では取得時の上限を送ります。本人がいないときは初回の上限と個別の既読をブラウザーの `tetraboard:notification-reads` に保存します。
- レイアウトごとに `ToastQueue` を作り、`useAppToastQueue()` で子の部品に渡します。`ToastRegion.svelte` は TB-389 の `Toast.svelte` を画面上部に表示し、非表示、ホバー、フォーカスの間は自動で閉じるまでの時間を止めます。`watchBadges.ts` は 5 秒間隔でバッジを確認し、`BadgeDetails.svelte` が表示された後に表示済みを送ります。バッジの表示時間は 5 秒です。
- 初回の JS は Brotli 品質 11 で殻だけの `/_web/dev/shell` が 60.70 KiB、部品の見本が 75.05 KiB です。公開ページの予算は 80 KiB です。

## 15. TB-381 で作ったページの公開スイッチ（2026-12-13）

上の「本番への出し方」の公開スイッチです。ADR 0027 により、本番では 3 つのまとまりを同時にオンにして全ページを一度に出します。まとまりは、初回の JS の予算の種類と、公開した後に戻す単位として使います。

- **まとまりの表**: 各ルートがどのまとまりに属するかを `src/lib/routeGroups.ts` の `routeGroups` だけで決めます。値は `public`、`account`、`board` のほか、公開スイッチによらず返す `always`（`/_web/healthz`）と、本番では渡す試しのページの `development`（`/_web/dev/*`）です。
  - `satisfies Record<RouteId, …>`（SvelteKit が生成するルート ID の型）なので、ルートを足して表に書き忘れると型の検査が落ちます。`test/routeGroups.test.ts` も `src/routes` のファイルと表を突き合わせます。
  - 初回の JS の予算の種類（`build/pageBudgets.ts`）も、この表から決めます。表にないルートはビルドが失敗します。前のパスの正規表現による分け方はなくしました。
- **スイッチの持ち方**: 画面の Worker の変数 `PAGE_RELEASES`（`wrangler.jsonc` の `vars`、JSON の値）です。`{ "public": true, "account": false, "board": false, "withheldRoutes": [] }` の形で、まとまりごとに `true` で画面の Worker が描画します。`withheldRoutes` に書いたルート ID（`/games/[gameId]` など）は、まとまりがオンでもサーバーの Worker へ渡します（ページ単位の巻き戻し）。
  - ローカルと開発環境はすべてオン、本番はすべてオフです。vars は環境ごとに引き継がれないので、各環境に全部を書きます。
  - 変数がない、形が違うときはすべてオフとして扱い、今の React のページを出します。
  - 判定は `src/lib/server/pageReleases.ts` の `shouldPassThrough` で、`hooks.server.ts` の `handle` の最初に行います。オフのルートは、URL もヘッダーも本文も変えずに `env.API.fetch` でサーバーの Worker へ渡します。
  - ルートの `+layout.server.ts` は、同じ `shouldPassThrough` でサーバーの Worker へ渡すルート ID の一覧を作ります。行き先が一覧にあれば、`+layout.svelte` の `beforeNavigate` で画面の中の遷移を取り消し、行き先の URL をページ全体で読み込みます。
- **切り替え方**: `wrangler.jsonc` の本番の `PAGE_RELEASES` を変える PR を作り、オーナーの承認を得て `main` へ出します（画面の Worker のデプロイが要ります）。急ぎの巻き戻しも同じ手順か、`wrangler rollback` で前の版へ戻します。Cloudflare のダッシュボードで変数を直接変えると、次のデプロイで `wrangler.jsonc` の値に戻るので使いません。
  - KV などの実行時に読む置き場は、変更が PR に残らず、新しい binding（外部サービスの設定）も要るので採りませんでした。
- **確かめたこと**: `test/pageReleases.test.ts` が `wrangler.jsonc` を読み、本番の設定ではまとまりの全部がオフで、オフのまとまりのページ（まだないので、まとまりごとに見本のルートを置いた表で確かめる）と試しのページがサーバーの Worker へ渡され、死活確認だけが画面の Worker で返ることを確かめます。ローカルと開発環境の設定では、どのページも画面の Worker が返します。本番の設定でのビルド（`deploy:dry-run`）で、デプロイの設定に `PAGE_RELEASES` がすべて `false` で入ることを確かめました。

## 16. 盤と駒、石（TB-365、TB-366）

- `apps/web-svelte/src/lib/board/shogi/` の `FourShogiBoardLayout.svelte` は両ゲームで共通です。プレイヤーの札は陣営ごとの snippet で渡します。
- `@tetraboard/shogi-ui` の `types`、`presentation`（`shogiAppearance.ts` を含む）、`notation`、`board-image`、`images`（`image-store` を含む）を React と共有します。`ShogiAppearanceProvider` は Svelte の context で `classic`、`futamoji`、`dark` を渡し、指定がないときは `classic` を使います。
- `apps/web-svelte/src/lib/board/` の `reversi/FourReversiBoard.svelte` と `gomoku/GomokuBoard.svelte` はそれぞれ二人用と四人用で共用します。`appearance` にリバーシは `classic`、`walnut`、`slate`、五目並べは `classic`、`celadon`、`indigo` を渡し、省略時はどちらも `classic` です。
- `board/motion.svelte.ts` は全ゲームの着地とリバーシの反転を扱います。`board/rotation.ts` は将棋の閲覧方向と、リバーシ・五目並べの表示座標から実盤への変換を扱います。
- 将棋の盤の操作のテストは `apps/web-svelte/test-dom/` にあり、`packages/shogi-ui/test-dom/board.test.tsx` と同じ項目を確かめます。happy-dom と Svelte のコンパイラで部品を描画し、テストのための依存は足していません。座標の変換、ポインターの位置からのマス、成りの選択の置き場所の計算は `test/shogiBoard.test.ts` で確かめます。
- 共有するパッケージのソースは、画面より緩い型の設定（`noUncheckedIndexedAccess` なし）で書かれています。そのため `tsconfig.shogi.json` で型の宣言だけを作り、画面の型検査はその宣言を読みます。
- 全ページで使う殻の部品が細かく分かれて初回 JS が増えないように、`vite.config.ts` で 1 つのチャンクにまとめています。
- 開発用の見本 `/_web/dev/boards` では、ページの表示後に 6 ゲームの盤とエンジンを読み込みます。`test-dom/stoneBoards.test.ts` でリバーシと五目並べの操作、見た目、着手の演出を確かめます。

## 17. 総合ロビー（TB-357）

- `/` は `public` の SSR ページです。`shell: { ownMain: true }` を指定し、ページ側で `<main>` とその末尾の `<SiteFooter links={footerLinks} />` を描画します。
- ブランド見出し、紹介文、公式 X、遊び方ガイド、6 ゲームへのリンク、フッターと、`generalLobbyMetadata` を使った検索・共有用のメタ情報、WebSite の構造化データを HTML に入れます。
- ブラウザでレート、大会の帯と参加状態、公開ルーム、大会一覧、最近の対局を取得します。大会の帯はヘッダーと取得結果を共有します。幅 767px 以下では初回から CSS で最近の対局を大会一覧の前に置き、起動後は DOM の順もそろえます。
- 共通部品は `src/lib/components/` の `lobby/`、`tournaments/`、`matches/`、`players/` に置きます。通常参加は `GeneralLobbyRooms` の `onJoin` に選んだルームを渡し、入室ダイアログ（下の 18 節）を開きます。
- 初回の JS は Brotli 品質 11 で 74.57 KiB です（公開ページの予算は 80 KiB。入室ダイアログは開くときに読み込みます）。

## 18. 入室ダイアログ（TB-395）

- 総合ロビーの「参加」で `src/lib/components/lobby/RoomEntryDialog.svelte` と `src/lib/client/roomEntry.ts` を遅延読み込みします。
- ゲームロビーの作成と番号での参加には T10 で同じダイアログをつなぎます。
- 入室の前に本人を読み直し、ダイアログを開いたときと本人やセッション（ゲストは入室の参照、登録者は `viewerRef`）が違えば操作を破棄します（[room.md](../specs/room.md#本人と席)）。ログインしていない人がゲストを作った場合だけ、本人の切り替えを通します。
- 設定の済んでいないプロフィールでの送信は、React と同じく何も出さずに戻ります。殻で初回設定へ移す条件は [26 節](#26-ログインと初回設定への誘導tb-363) にあります。
- 本人の一致は、ログイン中ならプロフィール ID と上の参照が前後ともそろうときだけとみなします。名前やアバターだけの更新では操作を続けます。
- 入室の途中にフォーカスなどで本人の確認が始まったら、最新の確認の結果を待ちます。照会より後の確認が済んでいれば、照会の応答で画面の本人を書き換えません。
- 作成と参加の要求に `?snapshot=1` を付けません。ルームの画面への状態の引き渡しは、ルームの画面を移すタスクで決めます。
- ゲストの連携先の案内で X を出すかどうかは、[26 節のログイン方法の API](#26-ログインと初回設定への誘導tb-363) で決めます。

## 19. ゲームロビー（TB-358）

- `/games/[gameId=lobbyGame]` は `public` の SSR ページです。`src/params/lobbyGame.ts` の一覧にある 6 ゲームを通し、一覧にないゲームはサーバーの Worker へ渡します。
- 初期 HTML にゲーム名、紹介、主要ルール、リンク、検索・共有用のメタ情報、パンくずの構造化データを入れます。四人五目並べ以外では、よくある質問と FAQ の構造化データも入れます。ヘッダーは `shell.initialNavigation` にゲーム ID を渡し、本文は `ownMain: true` でページが描画します。
- 起動後に `GameLobby.svelte` を読み込み、公開ルーム、大会、ランキング、最近の対局、投稿、お知らせをブラウザで取得します。幅 767px 以下では React と同じ `lobbyTab` で対局、ランキング、大会を切り替え、投稿は掲示板へ移ります。
- 総合ロビーの「ゲームを選択」から渡された `page.state.roomEntryIntent` は、作成を開くときに履歴から消します。
- ゲームロビーのフッターでは「お知らせ」の前に「不具合・ご意見」のボタンを置き、ゲームの配色でダイアログを開きます（第 32 節）。
- 結果の画面の「友達と遊ぶ」は T22 で作ります。練習対局で選んだ CPU レベルの引き渡しは、練習対局のページを移す T20 で扱います。
- 将棋だけを移した時点の初回の JS は Brotli 品質 11 で 66.66 KiB です（公開ページの予算は 80 KiB）。入室、練習対局、遊び方、掲示板公開のダイアログは表示するときに読み込みます。

## 20. レート戦のマッチング（T10b）

- 対応するゲームのロビーで `?matchmaking=1` のときだけダイアログを読み込みます。旧 URL の `/games/<id>/matchmaking` は、移行済みでレート戦のあるゲームだけ `matchmakingPath(game)` へ 302 で転送します。
- 待機中に履歴を戻る・進む操作でダイアログを離れるときは、`beforeNavigate` で移動を止め、取り消しが済んでから同じ履歴へ進みます。ログインの開始とボタンは掲示板の案内と共通です。
- 待機の制御権、再読み込み時の引き継ぎ、参加資格の保存形式は React とそろえます。成立時は割当を再確認し、待機の記録を残したまま参加資格だけを保存します。React のルームへ移ると制御タブの ID が変わり、復旧処理で参加資格が消えるためです。
- ルームの画面を移す T21 で、マッチングで入ったルームの記録と復旧処理を戻す。

## 21. 残りのゲームロビー（TB-359）

- 将棋と同じルートでリバーシ、五目並べ、四人リバーシ、四人将棋、四人五目並べを表示します。公開ルーム、最近の対局、大会はゲーム ID で絞り込みます。
- レート戦ボタンは将棋と四人リバーシで常に表示し、リバーシと四人将棋ではマッチング状態の `enabled` が `true` のときだけ表示します。この 4 ゲームではボタンの表示にかかわらず、旧 URL の転送と `?matchmaking=1` によるダイアログ表示が有効です。五目並べと四人五目並べの旧 URL はサーバーの Worker へ渡します。
- 四人用のランキングは、PC の「もっと見る」とスマホのランキングで対局モードを選べます。シングルスは優勝数、ダブルスは勝利数を表示します。撃破数は四人将棋のシングルス、レートはレート戦があるゲームのシングルスに限ります。
- 「CPUと遊ぶ」はゲームごとに `sessionStorage` の `tetraboard:practice-options:<id>` に `{ level, mode }` を保存します。開くときは保存した選択を復元し、四人用ではモード、二人用では CPU レベルにフォーカスします。
- 遊び方の本文はダイアログを開いたゲームの分だけ読み込みます。盤の画像は JS に埋め込まず、五目並べと四人五目並べで同じ画像を使います。ロビーの初回の JS は Brotli 品質 11 で 64.64 KiB です。

## 22. 掲示板の閲覧と投稿・返信の作成（TB-361、TB-403）

- `/posts`、`/games/[gameId=lobbyGame]/posts`、`/posts/[number]` は `public` の SSR ページです。一覧は末尾のスラッシュの有無を問いません。詳細は正の整数の公開番号だけを受け付け、末尾のスラッシュと符号化された数字を 308 で正規化します。番号でない値（`index.html` を含む）と存在しない投稿は 404、詳細の取得障害は 503 です。
- SSR では Cookie を渡さずに `env.API.fetch` で最初のページを取得します。一覧は常に noindex です。詳細は本番で API の `indexable` が真の公開投稿だけを検索対象にします。投稿のメタ情報と最初の返信を含む JSON-LD は Worker と同じ関数で作ります。削除済みの枠には JSON-LD を付けません。
- 起動後はセッションに応じて読み直します。総合一覧とスマホ幅のゲーム別一覧では、詳細を開くときに読み込んだ投稿とスクロール位置をタブ内に最大 8 件保持します。履歴には参照用のキーを入れ、閲覧者が一致したときだけ復元します。削除に成功したら保存した一覧からも本文を除き、枠を残すかは詳細 API で確かめます。
- ダイアログは開くときに、添付の棋譜は表示位置に近づいたときに読み込みます。局面の復元処理と盤はゲームに応じて読み分けます。選択画面で確定した棋譜は同じページの添付表示で再利用します。
- 起動後に一覧の上と詳細の返信の下で `Composer.svelte` を読み込みます。総合一覧の投稿先は直近のゲームを初期値にします。投稿には本人の対局履歴か公開棋譜の URL から局面を 1 つ添付できます。本文中の公開棋譜、大会、ルームの URL は取得時と送信時に同じ関数でリンクにします。
- 未ログインとゲストのアカウント連携では、移動直前に React 版と同じ `sessionStorage` の `tetraboard:registration-return` に下書きを保存します。総合一覧では `boardDraft` にゲームと添付を含め、ゲーム別一覧では復帰先 URL の `match` と `position` に添付を入れます。復帰先、種類、本文、添付、1 時間の有効期限を確かめて復元し、送信は本人の操作を待ちます。
- 送信に失敗したときは本文と添付を残し、同じ内容の再送には同じ `requestId` を使います。成功した投稿は一覧に反映し、返信は詳細を読み直して読み込み済みの返信と合わせ、元の一覧の返信数も更新します。一覧に戻るときは入力欄の表示後にスクロール位置を戻します。
- 初回の JS は Brotli 品質 11 で総合一覧と詳細が 74.43 KiB、ゲーム別一覧が 74.31 KiB です（TB-410 の時点）。

## 23. 大会の表示と参加（TB-360、TB-404）

- `/tournaments` と `/tournaments/[id]` は `public` の SSR ページです。末尾のスラッシュは付いていても転送せず、canonical はスラッシュなしにします。先頭が 0 の ID、数字以外を含む ID、安全な整数の範囲を超える ID、公開されていない大会は 404 です。
- SSR は Cookie を渡さず、Service Binding で一覧と確定順位を最後のページまで読みます。確定順位は未対局の人を除きます。取得全体の期限は 1.5 秒です。取得に失敗したときは 200 のままブラウザで再取得します。HTML は `no-store` で、本番で公開情報を取得できたときだけ検索の対象にします。
- 有効な番号の大会が見つからない場合は HTTP 404 のまま詳細画面を起動し、ブラウザで再取得できます。上部の戻るボタンは対象ゲームのロビーへ移動します。大会情報がないときは React と同じく四人将棋を使います。
- 起動後の一覧はロビーの大会カードを全ゲーム対象で使います。詳細と全順位は 5 秒ごと、進行中の部屋は 10 秒ごとに更新します。本人の成績はブラウザから取得し、本人が変わったら前の順位表を破棄します。
- ロビーのエントリーボタンは詳細ページで確認ダイアログを開きます。ゲストも名前を入力して参加できます。待機中は操作元のタブが非表示でも 5 秒ごとに参加状態を確認し、10 秒ごとに待機を更新します。別タブ・別端末への引き継ぎは制御タブの ID と世代を照合します。再読み込みでは保存した操作と世代が一致し、元のタブがロックを保持していない場合だけ自動で引き継ぎます。
- 対戦成立から 5 秒後、または「入室する」を押したときに制御権を再確認し、参加資格を保存して React のルームへページ全体の読み込みで移動します。T21 までは読み込みで制御タブの ID が変わり、React が大会へ戻すため、`tetraboard:tournament-room:*` は書きません。待機資格は React と同じ形式で sessionStorage に保存します。
- 大会ルールの下にチャットを置き、表示中は 5 秒ごとに更新します。履歴は最初の 50 件から最大 500 件まで読み込めます。下書きは大会ごとに sessionStorage、発言者の非表示設定は localStorage に保存します。
- 大会詳細のフッターは「お知らせ」から始まります。「不具合・ご意見」は総合ロビーとゲーム別ロビーのフッターに表示します。
- 詳細の操作とチャットは SSR 後に詳細画面と一緒に読み込みます。`/tournaments/[id]` の初回の JS は Brotli 品質 11 で 63.70 KiB です（公開ページの予算は 80 KiB）。

## 24. プレイヤーページとお知らせ（TB-362）

- `/players/[profileId]`、`/users/[handle]`、`/updates`、`/updates/[id]` は `public` の SSR ページです。末尾のスラッシュの有無を問いません。ハンドルは `@` または `%40` で始まるものを受け付け、それ以外はサーバーの Worker に渡します。
- SSR は Cookie を渡さず、`env.API.fetch` で公開 API を読みます。各応答は本文の読み取りを含めて 1.5 秒を期限とします。従来の Worker が画面を返す URL では、API の 404 と取得障害を画面の文言で区別し、取得障害のときだけ再試行を出します。
- title は「プレイヤーページ | TetraBoard」と「TetraBoard」です。どちらも `og:site_name` を付け、description と canonical は付けません。robots と `X-Robots-Tag` は noindex、follow です。キャッシュは `public, max-age=0, must-revalidate` とし、計測用 Cookie を発行するときは共通処理で public を private に替えます。
- プレイヤーの戦績と公開棋譜は `game` と `mode` で切り替えます。公開棋譜は React と `listPlayerMatchesContract` に合わせて最大 20 局です。大会優勝の回数は SSR に含め、優勝歴のダイアログは開くときに読み込みます。優勝歴の続きは `nextCursor` で取得します。
- 起動後にセッションを確認し、本人ならゲームとモードを履歴に入れて React の `/account` を開きます。他のプレイヤーにユーザー名があれば、クエリとハッシュを保って `/users/@ユーザー名` に置き換えます。旧 URL から移ったときはプロフィール ID も照合します。ヘッダー画像とサポーターバッジはブラウザーで更新します。
- お知らせ一覧は `cursor` で次のページに進みます。本文を開くとヘッダーのベルと同じ通知センターで既読を保存します。
- 初回の JS は Brotli 品質 11 でプレイヤーの両ルートが 72.41 KiB、お知らせの一覧と本文が 61.75 KiB です。

## 25. 棋譜の再生（TB-367）

- `/matches/[matchId]` は `public`、`/account/matches/[matchId]` は `account` の公開スイッチに従います。どちらも末尾のスラッシュの有無を問わず、HTML は 200 で返します。robots は `noindex,follow`、`X-Robots-Tag` は `noindex, follow`、`Cache-Control` は `no-store` です。
- 公開棋譜の SSR は `src/lib/server/match.ts` で Cookie を渡さずに公開詳細 API を読み、対局 ID とゲームから `matchShareMetadata` で共有カードを作ります。従来の Worker が使う D1 のメタ情報専用の読み取りは画面の Worker から直接呼べません。ID が不正な場合、非公開・該当なしの場合、本文の取得を含めて 1.5 秒以内に読めない場合は `roomShareMetadata` の共通カードを使います。棋譜本体や参加者は SSR のページデータに含めません。本人の棋譜はサーバーでは取得しません。
- ブラウザーで詳細と必要な分割棋譜を取得します。400 は URL の誤り、404 は閲覧できない旨を表示し、取得障害では再試行を出します。本人の棋譜で 401 を受けたら進行中のセッション確認を共有し、有効なら一度だけ詳細から読み直します。再度の 401 は手動で再試行できます。未ログインなら履歴を `/login` に置き換え、確認済みのログインを失った場合は履歴の `sessionLost` を真にします。
- 掲示板の添付と再生ページは `src/lib/replay/frames.ts` からゲームごとの復元処理を読み込みます。添付は指定局面だけを表示し、再生ページは `position` が範囲内の整数表記ならその局面、それ以外は最終局面から始めます。前後に一手ずつ移動するボタンと局面のセレクトで再生します。幅 1280px 以上では棋譜を盤の下に独立して置き、それ未満では対局状況に入れます。「盤面」と「ルーム」のタブを切り替えても局面と盤の向きを保ちます。
- `src/lib/components/room/boardAppearance.svelte.ts` は、セッションとサポーター資格の閲覧者が一致し、資格が有効なときに、プロフィールごとに保存した盤と駒・石の外観を適用します。盤か設定を表示中は 60 秒ごとに再確認し、資格を確認できなくなったら標準に戻します。設定の選択肢は `BoardAppearanceChoices` を開くときに読み込みます。
- `src/lib/components/room/` の `RoomLayout` は盤・状況・ルーム情報・チャット・棋譜操作を snippet で受け取ります。`RoomInfo`、`RoomStatusCard`、`ViewerControls` は対局中や観戦でも使えます。`PlayerCardView` がプロフィールと席の表示を受け持ち、`ShogiPlayerCard` と `StonePlayerCard` が表示中の局面から方向・石数・順位を求めます。`GameResult` は終局理由と対局者の行を受け取ります。保存棋譜の取得と認証の復旧は `MatchReplayPage`、局面と回転の状態は `SavedMatchReplayView` に置きます。
- 初回の JS は Brotli 品質 11 で公開が 61.72 KiB、本人が 61.58 KiB です。どちらも盤面のあるページの予算 120 KiB で検査します。

## 26. ログインと初回設定への誘導（TB-363）

- `/login` は `account` のページです。殻と確認中の表示を SSR し、訪問の記録が始まる前に初回 HTML に訪問マーカーと `noindex,follow` を入れます。HTTP ヘッダーも `X-Robots-Tag: noindex, follow` にします。サーバーでは本人情報を取得せず、ブラウザーで本人確認とログインフォームの表示を行います。
- 設定済みの登録者は `/account` へ、管理画面向け（`destination=admin`）なら `/admin` へ、履歴を置き換えてページを読み直します。認証エラー時と管理画面の Google 再認証時はログイン画面に残ります。OAuth の戻り先は従来どおりサーバーで決めます。
- 殻はログイン中で `profileCompleted` が偽なら、子ページに代わって `/account/setup` へ移します。`guestMerge` がクエリにあれば `?guestMerge=1` を付けます。初回設定への移動は殻だけが行い、履歴を置き換えてページを読み直します。
- 除外条件は React の `AccountSession` と同じです。総合ロビー、初回設定、アカウント設定、退会、サポーターと決済からのマイページ復帰、練習、公開の規約類、遊び方、フィードバック、四人将棋のルール、大会詳細、掲示板、お知らせ、公開棋譜、公開プレイヤーページ、管理画面向けログインを除きます。末尾のスラッシュやクエリ、履歴の判定は `profileSetupPath` で行い、移行の有無に依存しません。
- 公開の `GET /api/login-providers` は `getLoginProvidersContract` に従い、`{"providers":["google","discord"]}` を返します。サーバーの Worker の `twitterClientCredentials(env)` が認証情報を返すときだけ、中央に `"twitter"` が入ります。公開ロビーと同様に `Cache-Control: no-store` です。ログインページの読み込み時と、入室などで選択肢が必要になったときに取得し、表示中の部品で共有します。取得に失敗したら Google と Discord だけにします。React は従来の HTML の meta を使います。
- 「元の画面へ戻る」は `sessionStorage` の `tetraboard:registration-return` を消し、復帰先を履歴に渡します。SvelteKit では `goto` の `state.registrationReturn` を再読み込み後も保ちます。未移行または公開スイッチで React に戻したページは、React Router の `history.state.usr.registrationReturn` に入れて読み直します。
- 掲示板からの連携時は下書きに閲覧者の識別情報を添えます。認証失敗後に「元の画面へ戻る」を押したときは、未ログインやゲストのままでも、同じ閲覧者なら本文と添付を一度だけ復元します。React の既存レコードに識別情報がない場合はログイン画面を開いた時点の閲覧者と照合します。保存領域からの自動復元は登録・初回設定が済んだ場合だけです。
- 両ロビーは SvelteKit と React Router の履歴を読みます。履歴が渡らなかった場合は、同じタブの既存レコードに `oauthStarted: true` と入室下書き `entry` があるときだけ補います。作成から 1 時間未満でクエリを含む復帰先が一致するものに限り、復元時に履歴から復帰情報を除き、対応する保存データも消します。戻る・進むで再適用しません。
- React の保存形式では `entry` は `/games/` 以下に限られます。ゲームロビーは作成・参加のダイアログと入力を復元し、総合ロビーの `/` は復帰情報だけを消費します。終局後の `GuestRegistrationCompletion` は完了・中止時にルームへ結果を渡し、手続き終了後の「ロビーへ戻る」では復帰先を消します。
- 初回の JS は Brotli 品質 11 で `/login` が 61.70 KiB（予算 100 KiB）、総合ロビーが 74.24 KiB、ゲームロビーが 64.32 KiB、殻の見本が 60.39 KiB（各 80 KiB）です。ログインフォームは通常セッションの確認後に、ゲスト引き継ぎの画面は該当する場合に読み込み、これらの遅延読み込み分は初回の計測に含みません。

## 27. 初回のプロフィール作成（TB-405）

- `/account/setup` は `/login` と同じ `account` グループです。殻と確認中の表示を SSR し、初回 HTML に訪問マーカーと `noindex,follow`、応答に `X-Robots-Tag: noindex, follow` を入れます。サーバーでは本人情報を取得しません。
- ブラウザーで殻がログイン状態を確認します。未ログインなら `sessionLost` を渡して `/login` へ、設定済みなら `/account` へ、履歴を置き換えて移ります。初回設定が必要な場合だけ、ページが `GET /api/account/session` でプロフィールの詳細を読み直します。ファイル選択から戻ったときは殻の再確認結果をページで受け取り、失敗しても入力を残して再試行できます。本人が変わった場合は下書きを引き継ぎません。
- 殻は練習ページ以外で、`guestMerge=1` があり、ゲストではない利用者がログインしているときだけ `GuestMergeConfirmation` を遅延読み込みします。本人ごとに `GET /api/account/guest-merge` で保留を確認し、引き継ぐ場合は `POST`、断る場合やダイアログを閉じた場合は `DELETE` を送ります。確認に失敗した場合は再試行できます。
- ゲスト登録の引き継ぎがある場合は `GuestRegistrationCompletion` が状態を確認し、プロフィールが必要なときにフォームを表示します。`linkGuest` でクエリに `guestMerge` がある場合は引き継ぎ画面を出しません。保存時には引き継ぎ情報を読み直し、残っていれば登録 ID と秘密値をヘッダーに付けます。
- `ProfileForm` は初回設定のときに法的通知と別タブで開く規約類のリンクを表示し、名前、ID、アイコン、ひとこと、お気に入りゲームと同意の版を `FormData` で `POST /api/account/setup` に送ります。保存後は履歴を置き換えて `/account` を読み直し、登録後の復帰処理を引き継ぎます。
- アイコンは端末内で中央を正方形に切り抜き、256 × 256 の WebP に変換します。Canvas で WebP を出力できない場合は、`apps/web-svelte/src/lib/client/images/webpEncoder.ts` を遅延読み込みします。
- `/account/setup` の初回 JS は Brotli 品質 11 で 61.06 KiB（予算 100 KiB）です。起動後に読み込むフォームと検証処理、ゲスト引き継ぎの画面、WebP 変換の代替処理は初回の計測に含みません。

## 28. 本人のアカウントページ（TB-406、TB-412）

- `/account` は `account` グループです。殻、ゲームの選択ボタンと確認中の表示を SSR し、初回 HTML に訪問マーカーと `noindex,follow`、応答に `X-Robots-Tag: noindex, follow` を入れます。サーバーでは本人情報を取得しません。
- 未ログインなら `sessionLost` を渡して `/login` へ移ります。初回設定への移動は殻が担当し、殻が除外するサポーター決済からの復帰時だけページが担当します。登録後はゲストの統合確認と対局の引き継ぎを優先し、OAuth を開始した記録があれば復帰先に `registrationReturn` を渡します。決済からの復帰では通常の登録後の移動を行いません。
- 設定済みなら、ブラウザーでページが `GET /api/account/session` を読み直し、殻の本人と照合してひとことやお気に入りゲームを表示します。本人が変わったら編集の下書き、戦績と棋譜を破棄します。公開プレイヤーページからは `history.state.usr.accountSelection` を受け取り、ゲームごとのモードと本人ごとの棋譜の絞り込みを履歴に保存します。
- 登録者は `ProfileForm` から `PATCH /api/account/profile` で保存します。ゲストは名前と選んだプリセットを `PATCH /api/account/guest/name` で保存し、編集画面からの連携では保存後に認証を始めます。ゲストにはログアウトを表示しません。
- プロフィール編集を開くとヘッダー画像の設定を取得し、サポーターの資格がある間だけ画像を選べます。資格がない場合は保存済みの画像を表示せず、削除だけを受け付けます。画像がなければ資格についての説明を表示します。画像の中央を 4:1 に切り抜き、1200×300 の WebP（品質 85）に変換します。変換中と保存中はダイアログを閉じる操作とプロフィールの編集を止めます。
- 画像の差し替えと削除は `POST /api/account/supporter/profile-header` に本人、設定の版、操作 ID を渡し、成功後に公開画像を読み直します。同じ変更の再試行では操作 ID を再利用します。本人の再確認中は下書きを保持し、資格を取得し直すまで操作を止めます。
- 初回の JS は Brotli 品質 11 で `/account` が 59.41 KiB（予算 100 KiB）、`/` が 70.73 KiB、`/posts` が 73.26 KiB、`/login` が 58.26 KiB、`/account/setup` が 57.80 KiB、練習ページが 57.65 KiB です。共通の殻にヘッダーとナビゲーションをまとめ、ポップアップの処理を使う側に分けました。起動後に読み込む本人の詳細画面、編集フォーム、ゲストの操作と連携は初回の計測に含みません。

## 29. 練習対局の進行と CPU（TB-368）

- 五目並べとリバーシの進行、ルーム表示と棋譜への変換、保存、開始・終了の計測を `src/lib/practice/` に移しました。第 30 節の練習ページからゲームごとに読み込みます。`PracticeSession` はブラウザーで対局ごとに作り、画面を破棄するときに `dispose()` で復元と CPU の処理を中断します。明示的な退室のときだけ `leave()` で保存を消します。
- React と同じタブの `sessionStorage` を使います。`tetraboard:practice:<game>` は版 3 で、局の識別情報、席、条件、計測用の情報と着手列を保存します。着手列は座標と投了を表す `"resigned"` からなり、復元時に初期局面から再生します。`tetraboard:practice-options:<game>` は `level` と `mode` です。
- CPU はゲーム別の module Worker から既存のゲーム定義を呼び、Worker が使えない場合は同じ処理をメインスレッドに遅延読み込みします。手番の開始から 1 秒以上経ってから着手します。Vite の `practiceWorkerChunks` は対象の Worker の全 chunk を調べ、他のゲームの実装が含まれるとビルドを失敗させます。React と同じく対象の入口がない場合は検査を行いません。

## 30. 練習ページと 2 人・4 人の五目並べ、リバーシ、将棋（TB-413、TB-414、TB-415、TB-416）

- `/games/[gameId=practiceGame]/practice` は `board` グループで、`ssr = false` にします。`src/params/practiceGame.ts` で五目並べ、リバーシ、将棋とそれぞれの四人版の計 6 ゲームを受け付けます。タイトルと `og:site_name` は `TetraBoard`、検索の指定は `noindex,follow` です。
- ロビーで練習のダイアログを開くと、そのゲームの画面を先読みします。開始時は条件をタブ内に保存し、`goto` の `state` に `entry: "lobby"`、`level`、`mode` を渡します。
- ページは `afterNavigate` の `goto` で入ったときだけ `page.state` のロビー設定を採用します。同じ文書で初めて練習を開き、遷移が `enter`、Navigation Timing が `reload` で、末尾のスラッシュを除いた読み込み先がそのゲームの練習パスと一致するときだけ保存した対局を復元します。直接開いたときや履歴から戻ったときは Lv1 の新しい対局を始めます。
- ゲームごとのビューが `PracticeSession` を作り、本人確認を待たずに盤を表示します。局の ID が変わると `PracticeRoomShell` のタブやダイアログ、棋譜の選択を初期化します。対局中に別のパスへ移るときは `beforeNavigate` で止め、退室を確定すると保存を消して遷移を再開します。戻る・進むでは元の移動量で履歴を移動します。
- `StoneRoomBoard` は本人のカードを下に置き、終局後は `lastRound` から結果と棋譜を表示します。練習では幅 768px 以上で盤の下に対局状況と棋譜、右にルーム情報とチャットを使えない旨を表示します。それ未満では盤面とルームのタブ、対局状況から開く棋譜を使います。保存棋譜ページの切り替えは従来どおり 1280px です。
- 四人ゲームでは、やり直しと終局後の再戦で CPU レベルと一緒にシングルス・ダブルスを選べます。最初は現在の対局の条件を表示します。
- 四人五目並べと四人リバーシのシングルスで対局中に本人の順位が決まると、`PracticeSession` は `finishing` になり、`finishCpuMatch` で残りの手を Lv1 で待ち時間なしに進めます。手番表示、投了、やり直しを隠し、着手と設定変更を止め、退室は受け付けます。失敗時は `cpuFailure` に応じて再試行か再読み込みを案内します。残りの CPU の着手音は鳴らさず、終局音だけを鳴らします。
- `FourStoneRoomBoard` は保存棋譜と同じ `RoomBoardLayout`、`StonePlayerCard`、`PlayerCardView` と各ゲームの盤を使い、本人を下に置きます。四人リバーシでは自動パスも表示します。結果は保存棋譜と共通の `fourStoneResult` と `GameResult` で表示し、練習では持ち時間を省きます。
- 将棋は本人の手番で 500 手未満のときだけ「入玉宣言」を表示し、確認後に宣言します。手番の側に王手がかかっていれば対局状況に「王手」を表示します。持将棋の提案は出しません。
- `ShogiRoomBoard` は保存棋譜と同じ `FourShogiBoardLayout` と `ShogiPlayerCard` を使い、本人のカードと駒台を下に置きます。成りの選択は `roomPromotion` で保存し、再読み込みで同じ局面の合法手を確認してから復元します。
- `ShogiRoomAppearance` は `ShogiAppearanceProvider` に盤と駒の見た目を渡します。保存棋譜は設定を反映し、練習は React と同じく標準の見た目で、表示・サウンド設定に盤と駒の選択欄を出しません。
- 将棋は着手、入玉宣言、投了をイベント列として保存します。終局後は `GameResult` に結果を表示し、イベント列から非同期で局面を作って `ReplayCard` で最終局面からたどれるようにします。失敗時は再試行でき、再戦や画面の破棄で処理を中断します。
- 四人将棋の `FourShogiRoomBoard` は保存棋譜と同じ盤と駒を使い、本人を下に置きます。着手列と投了の有無から局面と脱落時の持ち駒を復元し、版 2 はシングルスとして読みます。シングルスで本人が脱落するとその時点で終局します。結果にはシングルスの順位またはダブルスのチーム別の勝敗を表示し、棋譜から求めた撃破相手を並べます。
- 四人将棋の「遊び方」は練習とは別の局面で進めます。`localStorage` の `tetraboard:four-shogi-tutorial:seen` がなければ自動で、対局中はボタンからも開始できます。画面と局面データを遅延読み込みし、自動開始時に `1` を保存します。読み込みに失敗したら練習画面に案内を出します。開始時に `tutorial_started`、全段階の完了時に `tutorial_completed` を送り、開始方法を `auto` と `button` で区別します。
- 遊び方の表示中は盤と対局状況を教材の盤と説明に差し替え、手番の印、盤上の通知、結果のダイアログと棋譜を隠します。スマートフォンでも説明を盤の下に置きます。
- 四人ゲームの結果では「もう一局」と「友達とルームを作る」の間に `ResultTournamentCard` を遅延読み込みします。同じゲームの開催中または次の大会があるときだけ表示し、表示時の `tournament_cta_viewed` と選択時の `tournament_cta_clicked` には `placement: "practice_result"` を渡します。
- 盤とルールはゲームごとのビューとともに遅延読み込みし、CPU の Worker はゲームごとに分けます。練習ページの初回 JS は Brotli 品質 11 で 57.88 KiB（予算 120 KiB）です。

## 31. アカウント設定と退会（TB-364）

- `/account/settings` と `/account/deletion` は `account` グループです。殻と確認中の表示を SSR し、訪問マーカー、robots と応答ヘッダーは `/account` と同じです。本人の情報とタブに保存した記録はブラウザーで読みます。
- 設定では未ログインなら `sessionLost` を渡して `/login` へ、ゲストなら `/account` へ移ります。登録者で `guestMerge=1` があれば、設定済みなら `/account`、未設定なら `/account/setup` で統合を確認します。それ以外ではログイン方法の一覧を取得し、統合や初回設定が必要ならそちらへ移ります。本人が変わると一覧と連携の状態を破棄します。
- 連携を始めるときは認可 URL を検査し、操作の印と公開プロフィール ID、追加先、開始時刻をタブに保存します。`/account` に `linkResult` と任意の `linkAttempt` だけで戻ると、登録後の移動より先に履歴を `/account/settings` に置き換え、結果と印を履歴の state で渡します。統合確認のクエリが混ざる場合は統合を優先します。本人の最新の一覧を取得してから、印と本人が一致する期限内の記録を消費します。成功の表示には一覧でも追加先の連携を確認します。
- 退会では登録した方法で再認証し、必要なら退室や追加したログイン方法の再認可を済ませてから、削除対象を確認して送信します。受付前は手続きを取り消せます。受付後はログイン状態を解除し、`sessionStorage` の `tetraboard:deletion-receipt` に保存した受付番号で、未ログインでも直ちに、その後は 10 秒ごとに状況を確認します。完了後に「確認を閉じる」で受付番号を消します。
- 初回の JS は Brotli 品質 11 で `/account/settings` が 57.77 KiB、`/account/deletion` が 57.75 KiB（予算は各 100 KiB）です。起動後に読み込む設定と退会のフォームは初回の計測に含みません。連携からの復帰の判定と内部の移動を足したため、`/account` は 59.66 KiB になりました。

## 32. 不具合・ご意見（TB-419）

- `/feedback` は未ログインでも使えるため、`/updates` と同じ `public` に含めます。初回 HTML には共通の枠とタイトル「TetraBoard」、robots の `noindex,follow` を入れ、HTTP の `X-Robots-Tag` は `noindex, follow` にします。フォームはブラウザーで描画します。
- 総合ロビーとお知らせからは引き続き `/feedback` へ移動します。ゲームロビーと保存棋譜の取得エラーでは、最初にボタンを押したときにダイアログとフォームを読み込みます。技術情報の画面種別は直接開いたページが `feedback`、ゲームロビーが `lobby`、棋譜のエラーが `error` です。対象の初期値はゲームロビーだけがそのゲームで、ほかは `all` です。
- 入力と添付画像はダイアログを閉じても同じ画面内で保持します。画像の変換中と送信中は閉じられません。画像を選ぶと既存の WebP エンコーダーを遅延読み込みします。送信に失敗したら、入力を変更するまで送信 ID と技術情報を含む同じ本文で再試行します。
- 初回 JS（Brotli 品質 11）は `/feedback` が 56.54 KiB、ゲームロビーが 60.91 KiB（予算 80 KiB）、公開棋譜が 58.15 KiB、本人棋譜が 58.00 KiB（予算 120 KiB）です。保存棋譜では取得エラーで「不具合・ご意見」を表示するときだけ `FeedbackEntry` を読み込みます。
