# 食い違い・未決・見直し候補の一覧

各領域のファイルの最後の節から、作り直しの前に開発者が判断したほうがよいものを集めました。全件と細かい根拠は、各行の「詳細」のファイルにあります。食い違いは、実装を正として docs 側が古いものとして書いています。

## docs と実装の食い違い

| # | 内容 | docs | 実装 | 詳細 |
| --- | --- | --- | --- | --- |
| 1 | 管理画面は Cloudflare Access で守り、アカウント ID の一覧による認可をやめ、3 画面にするとしています。実装は `ADMIN_ACCOUNT_IDS` と Google ログインのセッションで判定し、ユーザー一覧を含む 8 画面です。ADR の一覧も、この部分を有効のままにしています。 | `docs/adr/0005-posthog-and-admin.md:21`、`docs/adr/0009-analytics-on-cloudflare.md:26` | `apps/worker/src/admin/auth.ts:24`、`apps/admin/src/AdminNavigation.tsx:30` | [admin-analytics.md](admin-analytics.md)、[account-auth.md](account-auth.md) |
| 2 | 練習対局の仕様は「実装前」、ADR 0018 は「提案」のままです。実際には 6 ゲームとも実装済みです（TB-301）。 | `docs/specs/local-cpu-match.md:5`、`docs/adr/0018-practice-on-room-screen.md:3` | `apps/web/src/features/practice/practiceGames.ts:8` | [cpu-ai-tools.md](cpu-ai-tools.md) |
| 3 | 大会への導線の仕様は「実装前」ですが、結果画面のカード、総合ロビーの帯、KPI まで実装済みです。 | `docs/specs/tournament-cta.md:5` | `apps/web/src/features/tournaments/TournamentLobbyBand.tsx`、`apps/admin/src/Kpi.tsx:314` | [community.md](community.md) |
| 4 | 四人将棋とリバーシのレート戦の文書は、「導入案」「公開β」「本番公開には承認が必要」と書いています。本番の設定では、4 種のレート戦がすべて有効です。README の「MVPに含めないもの」にも、レーティングと他人の戦績閲覧が残っています。 | `docs/four-shogi-rated-match.md:1`、`docs/reversi-rated-match.md:44`、`docs/specs/matchmaking.md:67`、`README.md:711` | `apps/worker/wrangler.jsonc:82` | [play.md](play.md) |
| 5 | リバーシ 2 種の着手には、局 ID と局面の版が要らないとしています。実装は、どちらもない着手を拒否します。 | `docs/development.md:303`、`docs/rules/four-reversi.md:99` | `apps/worker/src/adapters/room/games/reversi/adapter.ts:27` | [games.md](games.md) |
| 6 | 将棋の CPU が持将棋に同意するときも、最低 2 秒を待つとしています。実装は人間の提案の直後に同意し、終局します。 | `docs/specs/room.md:149`、`docs/rules/shogi.md:45` | `apps/worker/src/adapters/room/games/shogi/progress.ts:129` | [games.md](games.md) |
| 7 | 「操作のないまま 24 時間たったルームは閉じる」とありますが、対局中のレート戦の部屋はこの判定から外れます。 | `docs/specs/room.md:48` | `apps/worker/src/adapters/room/games/shogi/cpuAdapter.ts:75` | [play.md](play.md) |
| 8 | Premium の凍結中も、既存の契約はサイトで解約できるとしています。実際には `/supporter` と `/account/supporter` が 404 で、解約画面に入れません。それでも、マイページには「契約管理へ」のリンクが出ます。 | `docs/specs/payments.md:9` | `packages/protocol/src/supporter.ts:105`、`apps/web/src/features/account/ProfileSupporter.tsx:51` | [premium-puzzle-settings.md](premium-puzzle-settings.md) |
| 9 | KPI 画面に Analytics Engine の間引きを出すとしています。実装は間引きを問い合わせず、件数の補正もしません。 | `docs/specs/analytics.md:149` | `apps/worker/src/kpi/report.ts:36` | [admin-analytics.md](admin-analytics.md) |
| 10 | 対局への参加はブラウザ ID を持つとしています。マッチングと大会のルームの参加者は、ブラウザ ID が空です。 | `docs/specs/analytics.md:42` | `apps/worker/src/flows/matchmakingRoom/prepareStorage.ts:55`、`apps/worker/src/flows/tournamentRoom/prepareStorage.ts:58` | [admin-analytics.md](admin-analytics.md) |
| 11 | ブラウザ以外のアクセスは記録しないとしています。`/api/client-errors` は User-Agent も Cookie も確かめずに記録します。件数の制限もタブごとで、ブラウザごとではありません。 | `docs/specs/analytics.md:32`、`docs/specs/analytics.md:72` | `apps/worker/src/usageEvents/clientErrors.ts:16`、`apps/web/src/shared/clientErrors.ts:17` | [admin-analytics.md](admin-analytics.md) |
| 12 | 掲示板と大会チャットの通報は、プロフィール設定済みの登録者と、名前設定済みのゲストに限るとしています。サーバーはそれを確かめていません。 | `docs/specs/board.md:160`、`docs/specs/tournament.md:87` | `apps/worker/src/adapters/community/boardReports.ts:14`、`apps/worker/src/adapters/community/chatReports.ts:6` | [community.md](community.md) |
| 13 | お知らせのロビー掲載先は 3 ゲームから選ぶとしていますが、実装は 6 ゲームから選べます。 | `README.md:641` | `packages/protocol/src/announcements.ts:34` | [community.md](community.md) |
| 14 | 構成文書は、AI の置き場所を未決とし、ログイン方法を Google と Discord だけ、配信を SPA フォールバックと書いています。席の排他も trigger で守るとしています。実装は Cloudflare Containers で、X ログインもあり、全パスで Worker が先に動き、席の排他は条件つきの INSERT です。 | `docs/architecture.md:10`、`docs/architecture.md:12`、`docs/architecture.md:30`、`docs/architecture.md:195` | `apps/worker/wrangler.jsonc:111`、`apps/worker/src/flows/accountSeats/fences.ts:81` | [api.md](api.md)、[realtime.md](realtime.md)、[cpu-ai-tools.md](cpu-ai-tools.md) |
| 15 | ローカル開発の手順は、同意の版 `2026-10-21` を送るとしています。今の版は `2026-11-26` で、違う版は拒否されます。デプロイの手順も、Durable Object を `GAME_ROOM` しか載せていません。 | `docs/runbooks/local-dev.md:18`、`docs/runbooks/deploy.md:25` | `packages/protocol/src/legalConsent.ts:2`、`apps/worker/wrangler.jsonc:118` | [operations.md](operations.md) |
| 16 | README は、ゲストの自動名「ゲストxxxxx」を前提にしています。今のゲスト作成は名前を必須にしています。 | `README.md:326` | `apps/worker/src/routes/guestRoutes.ts:55` | [account-auth.md](account-auth.md) |
| 17 | README は、共通ヘッダーを大会ページに付けるとしています。大会一覧 `/tournaments` には、ヘッダーもナビもありません。 | `README.md:564` | `apps/web/src/features/tournaments/TournamentListPage.tsx:4` | [screens.md](screens.md) |
| 18 | ADR 0016 は、申し込めるのを Google か Discord と連携したアカウントとしています。実装は X も含みます。同じく、練習対局の名前とアイコンも、仕様は Google か Discord としていますが、実装はゲスト以外の全アカウントです。 | `docs/adr/0016-stripe-payments.md:7`、`docs/specs/local-cpu-match.md:59` | `apps/worker/src/db/oauthCredentialProviders.ts:2`、`apps/web/src/features/practice/practicePresentation.ts:12` | [premium-puzzle-settings.md](premium-puzzle-settings.md)、[cpu-ai-tools.md](cpu-ai-tools.md) |
| 19 | `packages/ai/README.md` は、本番の AI 接続を有効にしていないとしています。本番の設定は `tetraboard-ai-prod` につながっています。 | `packages/ai/README.md:142` | `apps/worker/wrangler.jsonc:95` | [cpu-ai-tools.md](cpu-ai-tools.md) |
| 20 | リンク切れが 2 か所あります（`../player-card.md`、`README.md#アカウント削除`）。 | `docs/specs/matchmaking.md:152`、`docs/specs/room.md:312` | — | [play.md](play.md) |

## 未決

- 将棋の CPU が持将棋に同意するとき、自分の点数（24 点以上か）を確かめるべきかが決まっていません。今は確かめずに同意し、負けることがあります（`packages/shogi/src/adjudication.ts:85`）。[games.md](games.md)
- 四人将棋のレート戦で、合意引分を許すかが決まっていません。今は大会でだけ拒否します（`apps/worker/src/adapters/room/games/four-shogi/progress.ts:143`）。[games.md](games.md)
- レート戦の CPU の基準レートは、CPU 同士で出した暫定値です。四人将棋の最強枠を本番で採用するかも確かめられていません（`docs/four-shogi-rated-match.md:88`）。[play.md](play.md)
- 非公開ルームはありません。作り直しで持つかは未決です（`docs/specs/room.md:120`）。[play.md](play.md)
- Premium の凍結を解く時期と、本番に Stripe と X の秘密を登録する時期が決まっていません（`docs/runbooks/deploy.md:221`、`docs/runbooks/deploy.md:349`）。[operations.md](operations.md)
- 今日のパズルは、本番で無効のままです（`apps/worker/wrangler.jsonc:78`）。表を作る migration 0083 も本番に未適用です（2026-12-10 に確認）。#1 は 2026-12-14 の予定です。[premium-puzzle-settings.md](premium-puzzle-settings.md)、[data.md](data.md)
- 決済の証跡の保存期限は方針だけで、削除の処理がありません（`docs/runbooks/privacy.md:21`）。[data.md](data.md)
- README の KGI・KPI（満足度、重大障害など）と、今の KPI 画面の値の対応が決まっていません。保存している `kpi_monthly` を何に使うかも決まっていません（`README.md:720`、`apps/worker/src/kpi/monthly.ts:28`）。[admin-analytics.md](admin-analytics.md)
- テスト用アカウント `user.isTestUser` を設定する手順が、文書にもコードにもありません（`apps/worker/src/db/schema/auth.ts:28`）。[admin-analytics.md](admin-analytics.md)
- 利用規約と同意の版を、Tetra でサービスごとに持つか、共通にするかが決まっていません（`packages/protocol/src/legalConsent.ts:2`）。[seo-brand-legal.md](seo-brand-legal.md)
- アカウント全体の利用停止の手段がありません。Tetra の共通運営で要るかが決まっていません。[community.md](community.md)
- Durable Object の class 名、binding、名前の付け方を、作り直しでどう引き継ぐかが決まっていません。`migrations` の宣言がないため、class を変えるときの手順も確かめていません（`apps/worker/wrangler.jsonc:52`）。[realtime.md](realtime.md)
- 本番に登録されている秘密の一覧と、Better Auth の既定値（state Cookie の属性、回数制限、IP を取るヘッダー）は確かめていません。[operations.md](operations.md)、[account-auth.md](account-auth.md)

## 作り直しで見直したほうがよい点

### Tetra ID と共通基盤へ移すときに壊れやすいもの

- 本番の D1 の ID と `OAUTH_WRITE_DB_ID` が結び付いています。DB を替えると、新規登録と決済の書き込みが止まります（`apps/worker/wrangler.jsonc:81`）。[operations.md](operations.md)
- `BETTER_AUTH_SECRET` と `FEEDBACK_HASH_SECRET` は、保存済みのデータの暗号化とハッシュの鍵も兼ねています。替えると、退会時のトークンの取り消しと、フィードバックの照合ができなくなります。[data.md](data.md)、[account-auth.md](account-auth.md)
- ゲストは `user` の行（`isAnonymous=1`）で、Cookie でしか本人に戻れません。ゲストを昇格させても内部 ID は変わらず、棋譜はその ID に結び付いています。[account-auth.md](account-auth.md)
- Better Auth 1.7.5 の内部を 3 か所で差し替えています（登録の書き込み、`updateAccount` の条件、Discord の PKCE）（`apps/worker/src/adapters/account/oauthRegistration.ts:73`）。[account-auth.md](account-auth.md)
- 待機列のキーに、今の時計と合わない旧い値が残っています（例: `shogi:300000:30000:rated-v1`）。復旧のために保っています（`packages/protocol/src/matchmaking.ts:13`）。[realtime.md](realtime.md)
- 外部ツールの local-ai-widget は、画面の `aria-label`、`/rooms/{5桁}` の URL、WebSocket の形に直接依存しています。SvelteKit へ移すと動かなくなります。[cpu-ai-tools.md](cpu-ai-tools.md)

### 守りと不具合の候補

- `analysis-replay` は認証なしで、対局中の四人将棋の棋譜を返します（`apps/worker/src/routes/roomRoutes.ts:77`）。[cpu-ai-tools.md](cpu-ai-tools.md)
- セッションの期限を比べる方法が 2 通りあります。旧形式（整数）の行が残っていると、毎時の掃除で期限前に消え、プロフィール保存の照合は必ず失敗します。実データに旧形式が残っているかは確かめていません（`apps/worker/src/scheduledMaintenance.ts:111`、`apps/worker/src/adapters/account/profileWrites.ts:50`）。[account-auth.md](account-auth.md)
- 二人用ゲームの件数ランキングだけ、退会者を外す条件がありません（`apps/worker/src/adapters/rating/rankingReaders.ts:132`）。[play.md](play.md)
- 本文サイズの上限、Origin の検査、エラーの形、`no-store` の付与が、ルートごとにばらばらです。Hono の `use("*")` が親のルーターに広がり、後に登録した全 API に `no-store` が付きます（実際の応答では確かめていません）（`apps/worker/src/routes/tournaments.ts:41`）。[api.md](api.md)
- ルームの作成と WebSocket の接続に、回数と数の制限がありません。画面から送る計測にも、認証とサーバー側の件数制限がありません。[play.md](play.md)、[admin-analytics.md](admin-analytics.md)
- ルームのチャットの通報だけは管理画面がなく、`MODERATOR_TOKEN` の API でしか扱えません。通報の上限も、対象ごとに違います。[community.md](community.md)
- URL を見つける正規表現が、`node.js` のような普通の語も弾きます（`packages/protocol/src/rooms.ts:29`）。[community.md](community.md)

### 増え続けるデータと掃除

- 通知、掲示板、棋譜、`privacy_room_*` などは期限による削除がなく、増え続けます。`registration_flows` と `guest_promotions` も、完了しなかった手続きが残ります。[data.md](data.md)
- Durable Object の storage でも、`released:<部屋番号>`、`ended:<operationId>`、`cancel:<operationId>` が消されずに残ります。[realtime.md](realtime.md)
- 退会で物理削除する表を、手で列挙しています。新しい表を足したときに漏れても気付けません（`apps/worker/src/flows/accountPurge/deletionCleanup.ts:54`）。[data.md](data.md)
- 毎時の 15 個のジョブを、1 本の cron で順に実行しています。1 つが遅いと、後ろのジョブが遅れます（`apps/worker/src/scheduledMaintenance.ts:52`）。[operations.md](operations.md)
- 今日のパズルの補充は手動です。14 日以上放置すると配信が止まります。残り日数も、日付の数しか数えていません。[premium-puzzle-settings.md](premium-puzzle-settings.md)

### 二重持ちと使われていない機能

- SPA の URL を、ルーターと Worker の許可リストの 2 か所で持っています。片方だけに足すと、URL を直接開いたときに 404 になります（`apps/web/src/app/router.tsx:81`、`apps/worker/src/publicAssets.ts:43`）。[screens.md](screens.md)
- 検索の対象にするかどうかを、ビルド時の `VITE_SEARCH_INDEXABLE` と実行時の `APP_ORIGIN` の 2 つで決めています。HTML の meta の書き換えも 3 系統あります。[seo-brand-legal.md](seo-brand-legal.md)
- 通知とバッジのトーストは、別の台帳と別の既読を持っています。[premium-puzzle-settings.md](premium-puzzle-settings.md)
- 大会の勝ち点と順位の関数が、protocol と context の両方にあります。[community.md](community.md)
- 補充 CPU の名前とプロファイルの対応が、3 か所に分かれています。[cpu-ai-tools.md](cpu-ai-tools.md)
- 次のものは使われていません。作り直しで持ち込まない候補です。
  - `quickPlay: true` の分岐と、再同意の API `/api/account/legal`
  - 旧カジュアルの四人リバーシの待機列
  - 大会の `confirm` の `accept`
  - カタログの `rating`
  - `user.image` などの列
  - 段階名 `profile_required` の表示名
  - 大会チャットに残る `lobby_chat` の名前

  詳細は各ファイルの最後の節にあります。
- 決済は 24 の表と多くの秘密を持つ大きな仕組みですが、本番では一度も使われていません（本番の決済の表はすべて 0 件。2026-12-10 に確認）。Tetra で共通の課金にする前に、移すか作り直すかを決める必要があります。[premium-puzzle-settings.md](premium-puzzle-settings.md)
- 固定の OGP 画像 7 枚は、作り直す手順も素材もリポジトリにありません（`docs/development.md:1012`）。[seo-brand-legal.md](seo-brand-legal.md)
