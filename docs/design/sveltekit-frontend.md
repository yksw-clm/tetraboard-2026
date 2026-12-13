# 利用者向けの画面を SvelteKit で作り直す設計

利用者向けの画面（今の `apps/web`）を SvelteKit で作り直すときの、Worker の構成、ページごとの描画方式、移す順番、タスクの分け方をまとめます。決定の理由と却下した案は [ADR 0026](../adr/0026-sveltekit-client-worker.md) にあります。

- 状態: 承認済み（2026-12-11）。ADR 0026 と一緒に承認されました。開発者の決定は最後の「決定済み（2026-12-11）」にあります。2026-12-13 に、デザインの基準、本番への出し方、入口の切り替えの時期、移す順番を開発者の決定に合わせて直しました。
- 対象は `develop` の 31585907 です。今の仕様の棚卸しは [docs/inventory/](../inventory/README.md) にあります。
- ページの構成（どの URL に何を置くか）は、2026-12-12 に開発者が決めたものを下の「3. ページごとの描画方式」に書きます。元の案は Notion の「TetraBoard 新ページ構成・UI案」です。
- UI のデザイン（見た目）は、[docs/design/ui-mock/](ui-mock/README.md) のモックが基準です（2026-12-13 に開発者が了承）。モックで決めた仕様の要点は「3. ページごとの描画方式」の「モックで決めた仕様の要点」にあります。
- 今日のパズル（`/daily`、`/daily/:number`、`/daily/:n/og.png`）は移しません（下の「今日のパズル」）。
- 「未確認」と書いた外部仕様は、実装の最初のタスクで確かめます。

## 前提（開発者の決定、2026-12-11）

- 画面だけを SvelteKit で作り直します。Tetra ID とモノレポ化は行いません。
- Worker は 2 つにします。サーバー（今の API、Durable Objects、WebSocket、cron）と、画面（SvelteKit、adapter-cloudflare）です。
- `@tetraboard/shogi-ui` などの React の UI パッケージは削除し、SvelteKit のプロジェクトの中にまとめます。
- 初回の JS の予算は上げません。新しい構成では今より小さい予算にします。
- ゲームページ（`/games/:gameId`）の大見出しはゲーム名だけにします。検索向けの文言は title、description、紹介の節に置きます。今の実装も大見出しはゲーム名です（`apps/web/src/features/lobby/LobbyGameTitle.tsx:29`）。新しい画面でもこれを 6 ゲームすべての決まりにします。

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
- `robots.txt`、`/sitemap.xml`、`/sitemap-posts.xml` は SvelteKit の `+server.ts` で返します。静的な 9 件と大会、投稿は、今のサーバーの Worker の処理（`apps/worker/src/sitemap.ts`、`tournamentPages.ts:205`、`boardPages.ts:157`）と同じ内容を、API 経由で読んで組み立てます。サーバーに sitemap 用の読み取り API がなければ足します。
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
- 入口の切り替え（T5）は 1 回だけの作業です。共通の部品（トークン、部品、本物のヘッダーとフッター）ができたら、ページを移すより先に行います（2026-12-13 の開発者の決定）。本番の作業なので、平日の日中に開発者の確認のうえで行います。手順の案:
  1. 画面の Worker を、すべてをサーバーへ渡すだけの状態（公開スイッチがすべてオフ）で本番に出します（ページはまだ 1 つも描画しない）。この時点では入口ではありません。
  2. 平日の日中に、`tetraboard.net` の Custom Domain をサーバーの Worker から外し、画面の Worker に付けます。付け替えの間の空白の有無と、`wrangler deploy` での付け替えが可能かは**未確認**です。代わりに、同じホスト名で Custom Domain より先に動く Route（`tetraboard.net/*`）を画面の Worker に付ける方法もあります。この方法なら Custom Domain を外さずに済み、Route を消せば元に戻ります。どちらにするかは T5 の前に確かめます。
  3. `scripts/checkDeployment.ts` と手動の確認（ログイン、ルームの入室と WebSocket、レート戦の待機、大会の詳細）を行います。
- 巻き戻し:
  - まとまり単位、ページ単位: 公開スイッチをオフにします（下の「本番への出し方」）。画面の Worker からそのページのルートを消してデプロイしても同じです。どちらもリクエストはサーバーの Worker へ渡り、React のページが返ります。React の側のページは、全部を移し終えるまで消しません。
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

### ページの構成（開発者の決定、2026-12-12）

- **`/` 紹介ページ**: ロゴ、TetraBoard の紹介、「遊ぶ」ボタン、簡単な遊び方を置きます。検索の入口です。今の総合ロビーの中身はここから `/lobby` へ移ります。
- **`/lobby` 総合ロビー**: 新しい URL です。お知らせ（運営からのお知らせ。今の `/updates` の記事）、大会の予定、トレンドのゲーム、おすすめのゲームを置きます。ニュースは作りません。アチーブメントは将来に回します。ヘッダーの「ロビー」の行き先はここです。
- **`/games` ゲーム一覧**: 新しい URL です。6 ゲームを 2 人用と 4 人用に分けて並べます。
- **`/games/:gameId` ゲームページ**: URL は今のままです。タイトルと背景、お気に入りに追加するボタン、ルール、1 人プレイ（今の CPU との練習対局。`/games/:gameId/practice` へ進む）、ルームの一覧、ランキングを置きます。大見出しはゲーム名だけです（上の「前提」）。
- **`/players/:profileId` プレイヤーページ**: URL は今のままです。アイコン、表示名、ID、ひとこと、バッジ、ゲームごとの戦績（プルダウンで切り替え）を置きます。経験値とアチーブメントは将来に回します。
- **`/preferences` 設定ページ**: 新しい URL です。タブで「アカウント」（連携している OAuth）、「外観」、「音」に分けます。今の `/account/settings` の中身と、今ヘッダーのダイアログにある表示・サウンドの設定（[screens.md](../inventory/screens.md)）をここへ集めます。設定の項目と保存先は変えません。
- **お気に入り、トレンド、おすすめ**: 今回作ります。お気に入りは D1 の表と API、トレンドとおすすめは API です。サーバーの Worker に足し、画面の Worker は API 越しに読みます（上の「wrangler の環境」）。お気に入りはゲストも付けられます（モックで決定）。数え方と件数は、それぞれのタスクで決めて開発者の承認を得ます。
- **上に出てこないページ**: ルーム、棋譜、大会、掲示板、マイページ（`/account`）、ログイン、規約、お知らせ（`/updates`）、フィードバック、退会は、URL も役割も今のまま移します。見た目はモック（[docs/design/ui-mock/](ui-mock/README.md)）に合わせて変えます。今日のパズルは移しません（下の「今日のパズル」）。

### モックで決めた仕様の要点（2026-12-13）

モック（[docs/design/ui-mock/](ui-mock/README.md)）で決まった、利用者に見える仕様です。各ページのタスクはここと該当するモックの画面を参照します。細かい見た目はページを作るときに直して構いません。

- **プレイヤーのアイコン**: すべての場所で円形にします。
- **ヘッダー**: 紹介ページ（`/`）はロゴとログインだけです。ほかのページは、ロビー、ゲーム一覧、大会、掲示板を置きます。
- **ロゴ**: 今の SVG を使います（モックの `assets/tetraboard-mark.svg`）。
- **ゲームのサムネイル**: 本物の盤と駒の画像にします。
- **はじめてのプロフィールの作成**: 入力は名前とアイコンだけにします。ID は仮のものを自動で付けます（サーバーの API が要ります）。
- **お気に入り**: ゲストも ★ を付けられます。
- **掲示板**: 一覧の上に運営の投稿を固定します（サーバーの API が要ります）。
- **ゲストの終局画面**: 「この結果を記録に残す」とログインへの導線を出します。
- **大会**: ルールは今のままです。画面だけを改善します。
- **対局画面**: プレイヤー名は 10 文字まで省略しません。友達を待っている間は、盤の上に「友達を待っています」をかぶせます。
- **盤と駒**: 将棋と四人将棋は今の画像を使います。リバーシ、四人リバーシ、五目並べ、四人五目並べの 4 種は、モックの新しい石のデザインにします。
- **モックがないページ**: `/preferences`、退会、フィードバックは、今の中身を新しい部品で組み直します。

### 転送

- **`/` から `/lobby`**: ログイン中か、ゲストのセッションがある人だけを、画面の Worker の `handle` で `/lobby` へ 302 で転送します。初めての人と検索エンジンには紹介ページを返します。
  - 判定は Better Auth のセッションの Cookie があるかだけで行い、`/` のたびに API は呼びません。ゲストも Better Auth のセッションを持つので同じ判定で済みます（[account-auth.md](../inventory/account-auth.md)）。期限切れの Cookie で `/lobby` へ転送しても、`/lobby` は誰でも見られるので困りません。
  - 302（一時的な転送）にするのは、`/` の正規の中身が紹介ページだからです。検索エンジンは Cookie を持たないので転送を見ません。
  - Cookie で応答が変わるので、`/` の応答は共有のキャッシュに載せません（`Cache-Control: private` か `Vary: Cookie`。どちらにするかは実装のタスクで決めます）。
  - 転送のときに計測用 Cookie と訪問の目印をどう扱うかは、`/` を移すタスクで確かめます（上の「計測用 Cookie と訪問の目印」）。
- **`/account/settings` から `/preferences`**: `/preferences` を出すときに、`/account/settings` を `/preferences` へ恒久的な転送（308。末尾スラッシュの正規化と同じ）にします。今の `/account/settings` へのリンクと、`/account/settings` を戻り先にしている処理（OAuth の連携の戻りなど）を同じタスクで `/preferences` に直します。

### title、description、sitemap

- **`/`**: 今の総合ロビーの title（`TetraBoard | 四人将棋・四人リバーシをブラウザで無料対戦`）、description、canonical、OGP、構造化データ（[seo-brand-legal.md](../inventory/seo-brand-legal.md)）を、そのまま紹介ページに引き継ぎます。今の初期 HTML にある description の文と全ゲームへのリンクも紹介ページの HTML に入れます。
- **`/lobby`、`/games`、`/preferences`**: 新しいページの title と description は、そのページのタスクで案を出して開発者の承認を得ます。`/preferences` は本人だけのページなので noindex にします。
- **sitemap**: 静的な URL に `/lobby` を足します（今の 9 件が 10 件になります）。`/games` を載せるかは決まっていないので、ゲーム一覧のタスクで開発者に確かめます。`/preferences` は載せません。

### ページごとの描画方式

| URL | 描画 | 理由 |
| --- | --- | --- |
| `/` | 事前生成 | 紹介ページ。中身が利用者で変わらない。検索の入口。セッションのある人は `handle` で `/lobby` へ転送する（上の「転送」） |
| `/lobby` | SSR | 検索の対象。見出しと枠、お知らせ、大会の予定を HTML に入れる。トレンド、おすすめ、本人に関わるもの（お気に入りなど）を HTML に入れるかはデザインで決める |
| `/games` | 事前生成 | 中身が固定（6 ゲームを 2 人用と 4 人用に分ける） |
| `/games/:gameId`（6 ゲーム） | SSR | 検索の対象。見出し（ゲーム名だけ）、紹介、ルール、よくある質問を HTML に入れる。ルームの一覧、お気に入りの状態は画面の中で取る。ランキングを HTML に入れるかはデザインで決める |
| `/games/four-shogi/rules`、`/how-to-play` | 事前生成 | 中身が固定。今もビルド時に本文入りの HTML を作っている |
| `/terms`、`/privacy` | 事前生成 | 中身が固定。今は Worker が全文を差し込んでいる |
| `/tournaments`、`/tournaments/:id` | SSR | 検索の対象で、中身が変わる。エントリーや待機は画面の中 |
| `/posts`、`/games/:gameId/posts` | SSR | 一覧の最初のページを HTML に入れる（今は noindex。対象にするかは今と同じ） |
| `/posts/:number` | SSR | 検索の対象。本文、返信、JSON-LD を HTML に入れる |
| `/players/:profileId`、`/users/@:username` | SSR | 公開の情報だけ。今は noindex で、対象にするかは仕様の判断 |
| `/updates`、`/updates/:id` | SSR | 公開の情報だけ。今は noindex |
| `/matches/:matchId` | SSR（meta）＋ CSR（盤面と再生） | 共有の meta は SSR。再生は盤面と操作が中心 |
| `/rooms/:id` | SSR（meta）＋ CSR | 共有の meta だけ SSR。待機、対局、観戦は WebSocket で変わり続ける |
| `/games/:gameId/practice` | CSR | ゲームページの「1 人プレイ」から進む。ブラウザの中だけで進む。検索の対象外 |
| `/account/matches/:matchId` | CSR | 本人だけ。盤面と再生が中心 |
| `/preferences` | CSR | 本人だけ。noindex |
| `/account/settings` | 転送 | `/preferences` へ 308（上の「転送」） |
| `/login`、`/account`、`/account/setup`、`/account/deletion` | CSR | 本人だけ。Cookie を付けた SSR は要らない |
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

### 進め方（2026-12-13 の開発者の決定）

1. 準備: SvelteKit のアプリ、画面の Worker、CI、共通の殻（ログイン状態、計測、SEO の部品）を作ります（T1〜T4）。この時点ではページを 1 つも描画せず、すべてをサーバーへ渡します。
2. 共通の部品と公開スイッチ: モックのデザイントークン、共通の部品、本物のヘッダーとフッター、ゲームのサムネイルを作ります。あわせて、下の「本番への出し方」の公開スイッチを作ります。並べて、サーバーの Worker に次の API を足します。
   - お気に入り（D1 の表と API。ゲストも付けられる）
   - トレンドとおすすめ
   - 仮の ID（はじめてのプロフィールの作成で自動で付ける）
   - 運営の固定投稿（掲示板の上に固定する）
3. 入口の切り替え（T5）: 共通の部品ができたら、ページより先に本番の入口を画面の Worker にします。公開スイッチはすべてオフなので、利用者から見た変化はありません。平日の日中に開発者の確認のうえで行います（上の「デプロイの順番と巻き戻し」）。
4. 公開ページを作ります。紹介ページ（`/`）、総合ロビー（`/lobby`）、ゲーム一覧（`/games`）、ゲームページ、ルール、利用ガイド、規約、大会、掲示板、プレイヤー、お知らせです。
5. ログインして使うページを作ります。ログイン、プロフィールの作成、ゲストの記録の引き継ぎ、アカウント、`/preferences`、退会、フィードバックです。
6. 盤面: 6 ゲームの盤と駒の部品を作ります。将棋と四人将棋は今の画像を使い、リバーシ、四人リバーシ、五目並べ、四人五目並べの 4 種は新しい石のデザインにします。
7. 棋譜を作ります。
8. 練習対局を作ります。
9. ルームを作ります。
10. 後片付け: React の側とサーバーの HTML の処理を消します（下の「全部を移した後の削除」）。

- T1〜T25 は 2026-12-11 の分け方で、Notion の TB-349〜TB-373 です。2026-12-12 と 2026-12-13 に足したタスクは下の「5. タスク」にあります。
- 各ページのタスクは、モック（[docs/design/ui-mock/](ui-mock/README.md)）の該当する画面と、上の「モックで決めた仕様の要点」を基準にします。
- 1 つのページを作るタスクでは、次の 2 つを同じ PR で行います。
  - 画面の Worker にそのページのルートを足し、そのページが属するまとまりの公開スイッチの下に置く。
  - React の側の、そのページへのリンクをページ全体の読み込み（`reloadDocument`）にする。React の画面の中で遷移すると、スイッチがオンでも古い React のページが出てしまうためです。ページ全体の読み込みなら、スイッチがオフのときはサーバーの Worker へ渡って React のページが返るので、どちらの状態でも壊れません。
- React のルート、サーバーの Worker の許可リスト、その URL の HTML の書き換えは、スイッチをオフに戻したときの行き先なので、ページを作るタスクでは消しません。後片付けで消します。

### 本番への出し方（2026-12-13 の開発者の決定）

- 画面の Worker に、ページの公開スイッチを作ります。ページは次の 3 つのまとまりに分け、まとまりごとに一度に本番へ出します。
  1. 公開ページ一式（上の「進め方」の 4.）
  2. ログインして使うページ（上の「進め方」の 5.）
  3. 盤面のあるページ（棋譜、練習対局、ルーム）
- 本番では、スイッチがオフのまとまりのルートを、画面の Worker がサーバーの Worker へ渡します。React のページが返り、利用者から見ると今のままです。
- 開発環境では、すべてのスイッチをオンにします。作ったページから順に開発環境で確かめられます。
- ページ単位でもスイッチを切れるようにし、問題のあるページだけを巻き戻せるようにします（上の「巻き戻し」）。
- 目的は、並行期間（React と Svelte の 2 つのヘッダーが並ぶ期間）を短くすることです。まとまりの中のページを全部作り終えてから、一度にオンにします。
- 公開ページのまとまりには `/` と `/lobby` の両方が入るので、`/` の紹介ページ、`/lobby`、`/` から `/lobby` への転送は同時に本番に出ます。ログインして使うページのまとまりをオンにするときに、`/account/settings` から `/preferences` への転送が効き始めます。
- スイッチをどこに持つか（画面の Worker の変数など）と、切り替えにデプロイが要るかは、公開スイッチのタスクで決めます。

### 並行期間の扱い

- **共通のヘッダー**: Svelte のページには Svelte で作ったヘッダーを置きます。React のページは今のヘッダーのままです。モックのデザインは Svelte の側だけに入れ、React の側は直しません。公開ページのまとまりを本番に出してから、残りのまとまりを出すまでの間は、2 つのヘッダーの見た目が違います。この期間を短くするために、まとまりごとに一度に出します（上の「本番への出し方」）。気になる差（ナビの項目と行き先）だけは揃えます。公開ページのまとまりを本番に出したら、React のヘッダーの「ロビー」の行き先も `/lobby` に変えます。スイッチをオフに戻すときは、この変更も戻します。ヘッダーのリンクは、行き先が React か Svelte かによらず、通常のリンク（ページ全体の読み込み）にします。
- **ログイン状態**: 同じ Cookie と `GET /api/account/session` を両方が使うので、自動で揃います。ログイン、ログアウト、ゲストの作成の画面がどちらにあっても、行き来で状態は失われません。
- **Cloudflare Web Analytics**: Svelte のページにも同じトークンのビーコンを入れます（今は `apps/web/build/webAnalytics.ts:3`）。入れるのは本番だけで、画面の Worker の実行時の変数で決めます。React と Svelte の行き来はページ全体の読み込みなので、ページビューはそれぞれ 1 回ずつ数えられます。
- **Analytics Engine**: 画面から送る計測（`POST /api/visits`、`page_viewed` などの funnel のイベント、`/api/client-errors`）は、送り先と本文を変えずに Svelte の側へ移します。今の送り方は `apps/web/src/shared/visits.ts`、`apps/web/src/shared/funnelEvents.ts`、`apps/web/src/shared/clientErrors.ts` にあります。訪問の開始は起動時に 1 回だけ送る決まり（[ADR 0014](../adr/0014-visit-from-client.md)）なので、React と Svelte をまたいでも、それぞれの読み込みで 1 回ずつ送る今の振る舞いと同じです。
- **お知らせ、通知、バッジのトースト**: 初めのうちは React の側だけにあります。Svelte の側に移すまで、移したページでは出ません。どのまとまりに合わせて移すかは、モックを基に、そのまとまりのタスクで決めます。

### 全部を移した後の削除

1. `packages/shogi-ui/src/shogiNotation.ts` を `packages/shogi` へ移します。`packages/daily-puzzle` の問題の生成がこれを使っているためです（`packages/daily-puzzle/package.json:28`）。
2. サーバーの Worker から、画面の HTML の処理を消します（`publicAssets.ts`、`htmlAssets.ts`、`loginProviderHtml.ts`、`roomShareHtml.ts`、`tournamentPages.ts`、`boardPages.ts` の HTML の部分、`sitemap.ts`）。`run_worker_first` と `assets` は管理画面の分だけにします。
3. `apps/web` と `packages/shogi-ui` を消します。今日のパズルの React のページも一緒に消えるので、その前に、今日のパズルを消すか残すかを開発者が決めます（上の「今日のパズル」）。ルートの `package.json` の `build` と `dev`、`scripts/buildAssets.ts`、CI の手順から外します。
4. `docs/architecture.md`、`docs/development.md`、`docs/testing.md`、`docs/runbooks/deploy.md`、`docs/runbooks/local-dev.md` を新しい構成に合わせます。
5. 管理画面（`apps/admin`）は React のまま残ります。React の依存はリポジトリに残ります（最後の「決定済み」）。

## 5. タスク

タスクは Notion の「TetraBoardタスク管理」に TB-349〜TB-373 として起票済みで、2026-12-12 のページ構成の決定に合わせて、紹介ページ、ゲーム一覧、お気に入りの API、トレンドとおすすめの API のタスクを足しました。2026-12-13 に、モックと本番への出し方の決定に合わせて TB-378〜TB-383 を足し、TB-367 から今日のパズルを外しました。Notion が正本です（計画はリポジトリに置かない決まりのため）。この文書の T1〜T25 の番号は、TB-349〜TB-373 の起票の元にした分け方です。

## 6. リスク

- **WebSocket と Service Binding**: 開発環境では Service Binding 越しに受け渡せることを確かめました（T2）。本番の負荷のもとでの振る舞いは、入口の切り替え（T5）の後に確かめます。
- **入口の切り替え**: Custom Domain の付け替えに空白が出ると、短い間サイトに届かなくなります。T5 の前に、Route を使う方法と比べて確かめます。
- **IP のヘッダー**: Service Binding で `CF-Connecting-IP` が失われると、Better Auth の回数制限が全員で 1 つの枠になります。開発環境では失われないことを確かめました（T2）。
- **2 つのヘッダーの共存**: 移行中は React と Svelte で見た目の違うヘッダーが並びます。期間が長いほど利用者が混乱します。まとまりごとに一度に出す公開スイッチ（「本番への出し方」）で期間を短くし、まとまりの間も間を空けずに進めます。
- **SEO の変化**: HTML の中身が変わると、検索の順位が動く可能性があります。title、canonical、構造化データは変えず、本文の変化はデザインの承認のときに確かめます。
- **ページ構成の変更による検索への影響**（2026-12-12 の決定）:
  - `/` の中身が総合ロビーから紹介ページに変わります。title、description、canonical、構造化データは引き継ぎますが、本文が変わるので `/` の順位が動く可能性があります。
  - `/lobby` は新しい URL なので、検索に載るまで時間がかかります。sitemap に載せ、`/` とヘッダーからリンクします。
  - `/account/settings` は検索の対象ではありませんが、外部やブックマークからのリンクを失わないよう `/preferences` へ転送します。
  - `/` の 302 は Cookie のある人だけなので、検索エンジンには転送が見えません。Cookie のない取得で紹介ページが返ることを、`/` を出すタスクで確かめます。
  - 確かめ方: `/` と `/lobby` を出した後、Google Search Console で、URL 検査で `/` と `/lobby` の取得結果（転送されず紹介ページが返る、`/lobby` が登録できる）を見て、sitemap の再送信と読み取りの成功を確かめ、検索パフォーマンスで `/` の表示回数、クリック数、掲載順位を出す前の 4 週間と比べます。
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
6. **ページのデザイン**: 開発者が後で示します。土台（T1〜T4）はデザインを待たずに進め、見た目は仮のものにします。2026-12-13 に、[docs/design/ui-mock/](ui-mock/README.md) のモックが基準になりました。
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

見た目は仮のものです。モック（[docs/design/ui-mock/](ui-mock/README.md)）に合わせて差し替えます。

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

## 12. TB-379 で作った共通の部品（2026-12-13）

UI のモック（2026-12-13 に開発者が実装の基準として了承）の「デザイントークン（案）」と「コンポーネント」に合わせました。

- **トークン**: 色、ゲームの色、文字、角の丸み、余白、影、ヘッダーの高さを `src/lib/styles/global.css` の CSS 変数（`--tb-*`）にしました。ルートのレイアウトが読み込みます。部品は色や角の丸みの値を直接書かず、この変数を使います。
- **文字**（開発者の決定、2026-12-13）: 日本語はウェブフォントを読まず、端末のフォント（Noto Sans JP、ヒラギノ、游ゴシック、メイリオの順）を使います。数字だけ Space Grotesk の latin の可変フォント（woff2、22 KB、OFL）を `src/lib/assets/fonts/` に置き、`.tb-number` で使います。Google Fonts などの外部サービスは使いません。
- **部品**: `src/lib/components/ui/` に置きました。ボタン（`Button`、`IconButton`、`TextLink`）、選ぶ・入れる部品（`Chip`、`SegmentedControl`、`ChoiceRow`、`Switch`、`TextField`、`PageTabs`）、印（`Badge`、`RankTile`）、カードと枠（`Panel`、`Felt`、`GameCard`、`StatTile`、`ListRow`、`EmptyState`）、プレイヤー（`Avatar`、`PlayerCard`）、持ち駒台の枠（`HandStand`）、画面の骨組み（`PageContainer`、`BottomBar`、`Modal`）です。
  - プレイヤーのアイコンはどこでも円形です（開発者の指示）。席の色は外側の縁で見せます。
  - プレイヤーのカードは、名前（1〜10 文字）を省略・折り返しせずに出し、「手番」を名前の下、持ち時間の左に置きます。PC は 220×64px、スマホは 182×52px です。ホストの王冠と接続の印は、ルームを移すタスクで足します。
  - シートとダイアログは `<dialog>` の `showModal` を使います。
  - 対局画面の上のバーは、ルームを移すタスクで作ります。ヘッダー、フッター、スマホのメニューは TB-380 で作りました（14.）。
- **試しのページ**: `/_web/dev/components`。ほかの試しのページと同じく、本番ではサーバーの Worker へ渡します。
- **初回の JS**: 試しのページ（全部の部品を読む）で 50.8 KiB、殻だけのページで 42.4 KiB です（Brotli 品質 11）。トークンは CSS なので初回の JS に入りません。
- **部品のテスト**: 部品のテストの道具はまだ足していません。見た目は試しのページを Chrome（headless）で撮ってモックと見比べました。

## 13. お気に入りの API（2026-12-13、TB-376）

- ゲームの★を、サーバーの Worker の D1 の表と `GET`・`PUT`・`DELETE /api/account/game-favorites` で作りました。振る舞いの正本は [ゲームの★の仕様](../specs/lobby-games.md) です。
- ★はプロフィールの「お気に入りゲーム」とは別の、本人だけの印です。ゲストも付けられます。本人がいないときは 401（`identity_required`）を返し、ゲストは作りません。画面がログインかゲストの作成を案内します。
- ゲームページの SSR では★を HTML に入れず、画面の中で読みます（上の「ページごとの描画方式」）。

## 14. TB-380 で作ったヘッダー、フッター、ゲームのサムネイル（2026-12-13）

- **ヘッダー**（`src/lib/components/SiteHeader.svelte`）: 高さは PC 48px、スマホ 44px。紹介ページ（ルート ID が `/`）はロゴと「ログイン」だけ、ほかのページはロビー（`/lobby`）、ゲーム一覧（`/games`）、大会、掲示板を置き、今いる所に緑の下線を引きます。項目と行き先は `src/lib/navigation.ts` の 1 か所で決めます。`/lobby` と `/games` はまだないので、ページができるまで開発環境では 404 です。
  - 右側は、ログイン中ならアイコン（`avatarUrl`、ないときはプリセットの色）と名前（`/account` へ）、そうでなければ「ログイン」と「遊ぶ」（`/games` へ）です。モックの通知のベルとアカウントのメニューは、通知を Svelte の側へ移すタスクで足します。
  - リンクはすべてページ全体を読み込み直します（`data-sveltekit-reload`）。
- **スマホのメニュー**（`SiteMenu.svelte`）: 860px 以下でヘッダー左のハンバーガーから、左に 300px の `<dialog>` を開きます。ログインの呼びかけ（ゲストは「ログインして記録を残す」）、サイトのメニュー、マイページ・設定（`/preferences` ができるまでは `/account/settings`）・フィードバック、規約を置きます。
- **フッター**: ロゴ、利用規約、プライバシーポリシー、フィードバック、公式 X（`https://x.com/tetraboard`、今の総合ロビーと同じ）。
- **ロゴ**: `apps/web/public/assets/brand` の mark と wordmark の SVG をそのまま `src/lib/assets/brand/` に写し、React の画面と同じく wordmark は Tetra と Board の 2 枚を墨と緑のマスクで重ねます。CSS から読むので初回の JS に入りません。
- **ゲームのサムネイル**: モックの 6 枚（五目並べ 2 種は `-v2`）を `src/lib/assets/games/<ゲーム ID>.jpg` に置きました。`src/lib/games.ts` が `@tetraboard/protocol/games` の名前・人数・行き先とサムネイル・ゲームの色・小さいアイコンの切り抜き位置（モックの各画面の `background-position` と `background-size`）を合わせ、`satisfies Record<GameId, …>` でゲームを足したときの書き忘れを型の検査で落とします。一覧は `games` から作り、`GameCard` と `GameIcon` はゲーム ID だけを受け取ります。
- **初回の JS**: ヘッダーとメニューを入れた殻だけのページで 45.9 KiB（TB-379 の時点から 3.5 KiB 増）、全部の部品を読む試しのページで 53.7 KiB です（Brotli 品質 11）。
