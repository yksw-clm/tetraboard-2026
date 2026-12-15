# 0026 利用者向けの画面を SvelteKit で作り直し、画面の Worker を API の Worker の前に置く

- 状態: 承認済み（2026-12-11）。[0012](0012-web-stays-react.md) を置き換えます。「ページの構成と UI も作り直します」は [0027](0027-keep-current-ui-on-sveltekit.md) で置き換えました（2026-12-15）。設計の詳細は [docs/design/sveltekit-frontend.md](../design/sveltekit-frontend.md) にあります。

## 状況

[0012](0012-web-stays-react.md) では、速さの改善が小さく、書き直しの間に機能凍結が続くことを理由に、web を React のままにしました。2026-12-11 に、開発者が次のように決め直しました。

- 利用者向けの画面（`apps/web`）だけを SvelteKit で作り直します。Tetra ID とモノレポ化は行いません。
- ページの構成と UI も作り直します。中身は開発者が後で示します。
- 初回の JS の予算（`apps/web/build/initialJsBudget.ts:4`）は上げず、新しい構成ではより小さい予算にします。

2026-12-11 に測った初回の JS は、ページごとに Brotli で 226〜301 KiB です。そのうち React、react-router、HeroUI だけで 161〜170 KiB あり、アプリのコードより大きいです（内訳は設計文書の「今の初回の JS」）。0012 で考えた「速さの改善はほとんど見込めない」は LCP についての判断で、JS の量はまだ大きく減らせます。

0012 の時点と違い、機能凍結はしません（[0013](0013-lift-feature-freeze.md)）。ページ単位で切り替えるので、移していないページの機能開発は React 側で続けられます。

## 決定

- Worker を 2 つにします。
  - **サーバーの Worker**: 今の `apps/worker`。API、Durable Objects、WebSocket、cron、管理画面の配信を受け持ちます。名前、D1、R2、Durable Object は変えません。
  - **画面の Worker**: 新しい SvelteKit のアプリ（`@sveltejs/adapter-cloudflare`）です。
- 入口は画面の Worker にします。画面の Worker は自分が描画するページだけを返し、それ以外のリクエストは Service Binding でサーバーの Worker へそのまま渡します。`/api/*`、WebSocket、まだ移していない React のページも含みます。
- SSR からサーバーの Worker を呼ぶときも、同じ Service Binding を使います。
- React の UI パッケージ（`packages/shogi-ui`）は削除し、盤面の部品は SvelteKit のプロジェクトの中に作り直します。ゲームのルールと共有の型のパッケージ（`packages/shogi` など 6 ゲーム、`game-contract`、`protocol`、`daily-puzzle`）は、サーバーの Worker も使っているので残します。
- 公開ページから順にページ単位で切り替え、対局ルームを最後にします。全部を移した後に `apps/web` と `packages/shogi-ui` を削除します。

## 却下した案

- **Workers Routes でパスごとに 2 つの Worker へ振り分ける（`tetraboard.net/api/*` をサーバーへ）。** 開発環境は `workers.dev` で動いていて Routes を使えません。2 つの Worker が別のホスト名になると同一オリジンでなくなり、Cookie と Origin の検査が崩れます。移行中のページの切り替えも Cloudflare の設定変更になり、コードで巻き戻せません。
- **サーバーの Worker を入口のままにし、移したページだけを画面の Worker へ渡す。** SSR のためにサーバーの Worker への Service Binding が要るので、Binding が両方向になります。画面の Worker の静的アセットも、すべてサーバーの Worker を経由して課金の対象になります。
- **1 つの Worker に SvelteKit と Durable Objects を同居させる。** 画面だけの変更でも、Durable Object と cron を持つ Worker 全体のデプロイが要ります（0002 で却下した理由と同じ）。
- **React のまま初回の JS を減らす。** React、react-router、HeroUI の 161〜170 KiB は、画面を作り直さないと減らせません。開発者は UI も刷新すると決めています。

## 影響と未決

- 移行中は、React のページと Svelte のページの行き来がページ全体の再読み込みになります。
- 開発環境の公開 URL が画面の Worker の URL に変わるので、`APP_ORIGIN` と OAuth のコールバック URL の登録を変える必要があります。開発用の独自ドメインを使うかは未決です。
- Service Binding 越しの WebSocket の受け渡し、`CF-Connecting-IP` などのヘッダーの引き継ぎは**未確認**です。最初のタスクで開発環境で確かめます。
- 計測用 Cookie を今は HTML の応答で発行しています（`apps/worker/src/usageEvents/visit.ts:63`）。事前生成のページを静的アセットとして返すと発行できません。発行の場所を変えるかは未決です。
- 外部ツールの `apps/local-ai-widget` は画面の `aria-label` とルームの URL に依存しており、ルームを移すと動かなくなる可能性があります（[docs/inventory/findings.md](../inventory/findings.md)）。API と WebSocket だけを使う `apps/player-bot` は影響を受けません。
