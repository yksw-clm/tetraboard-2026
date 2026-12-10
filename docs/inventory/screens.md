# 画面と URL

利用者向け Web（`apps/web`）、Worker が直接 HTML を返すページ、管理画面の URL を一覧にし、各画面でできること、ログインの要否、PC とスマホの違い、共通の枠（ヘッダー、ナビ、フッター、読み込みとエラー、UI 部品、スタイル）をまとめます。各機能の中身は担当の棚卸しファイルに任せ、ここでは入口と枠だけを書きます。

## 配信の仕組み

- 利用者向け Web は React Router の SPA です。ルートは 1 か所で定義し、ほとんどの画面は遅延読み込みです。
- Worker は `/api` 以外のパスを静的アセットへ渡します。そのとき、パスごとに次のどれかの HTML を返します。
  - ビルド時に作った初期 HTML（`/`、6 つのゲームロビー、四人将棋のルール、`/how-to-play`）。
  - Worker が `app.html` を書き換えた HTML（大会、掲示板の投稿、公開棋譜、ルーム、今日のパズル、利用規約、プライバシーポリシー）。
  - 書き換えない `app.html`（ログインやアカウントなど、ほかの SPA 画面。`noindex,follow`）。
  - どれにも当たらなければ `404.html` を HTTP 404 で返します。
- SPA として配る URL は Worker の許可リストにあるものだけです。React のルートを足しても、このリストに足さないと直接開くと 404 になります。
- 本番だけ、HTTP と旧ホスト（workers.dev）から `https://tetraboard.net` へパスとクエリを保って 308 で転送します。
- 検索向けの扱い（title、robots、canonical、OGP）は [seo-brand-legal.md](seo-brand-legal.md) にあります。
- **根拠**: `apps/web/src/app/router.tsx:81`、`apps/worker/src/worker.ts:106`、`apps/worker/src/publicAssets.ts:43`、`apps/worker/src/publicAssets.ts:193`、`apps/web/build/generatePublicLobbies.ts:28`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: SPA の URL を Worker 側の許可リスト（`isSpaPath`）とルーター定義の 2 か所で持っています。作り直しでは 1 か所にまとめないと、片方だけ足して 404 になる事故が起きます。

## URL の一覧

ログイン欄の「ゲスト可」は、ログインしていない人も開けることを指します。入室や投稿などの操作に必要な資格は各ファイルに書きます。

| URL | 画面 | ログイン | 初期 HTML |
| --- | --- | --- | --- |
| `/` | ホーム（総合ロビー） | ゲスト可 | ビルド時生成 |
| `/games/:gameId`（6 ゲーム） | ゲームロビー | ゲスト可 | ビルド時生成 |
| `/games/:gameId?matchmaking=1` | ゲームロビーの上にレート戦のダイアログ | 登録者のみ対局可 | 同上 |
| `/games/:gameId?lobbyTab=rankings\|tournaments` | スマホのロビーのタブ（PC では該当の節へスクロール） | ゲスト可 | 同上 |
| `/games/:gameId/practice` | CPU との練習対局（ブラウザ内で完結） | ゲスト可 | `app.html` |
| `/games/four-shogi/rules` | 四人将棋のルール | ゲスト可 | ビルド時生成 |
| `/how-to-play` | 利用ガイド | ゲスト可 | ビルド時生成 |
| `/rooms/:id?invite=…` | ルーム（対局、観戦、待機） | ゲスト可（入室時にゲストを作る） | Worker が共有用 meta を差し込む |
| `/matches/:matchId` | 公開棋譜 | ゲスト可 | Worker が共有用 meta を差し込む |
| `/account/matches/:matchId` | 本人の棋譜 | ゲストを含む本人のみ | `app.html` |
| `/posts` | 全ゲームの掲示板 | ゲスト可（投稿は登録者のみ） | Worker（`app.html`、noindex） |
| `/games/:gameId/posts` | ゲーム別の掲示板 | 同上 | 同上。未知の gameId は 404 |
| `/posts/:number` | 投稿の詳細 | 同上 | Worker が本文と meta を差し込む |
| `/tournaments` | 大会一覧 | ゲスト可 | Worker が一覧と meta を差し込む |
| `/tournaments/:id` | 大会の詳細 | ゲスト可（エントリーは名前設定済みのゲストか登録者） | Worker が詳細と meta を差し込む |
| `/daily`、`/daily/:number` | 今日のパズル | ゲスト可 | 配信が有効なときだけ Worker が meta を差し込む |
| `/daily/:number/og.png` | 今日のパズルの共有画像 | なし | Worker が合成 |
| `/players/:profileId`、`/users/@:username` | 公開プレイヤーページ | ゲスト可 | `app.html` |
| `/login` | ログイン、登録 | 未ログインかゲスト。登録者は `/account` へ移る | `app.html` |
| `/account/setup` | 初回のプロフィール設定 | セッションあり | `app.html` |
| `/account` | マイページ | セッションあり（ゲスト可） | `app.html` |
| `/account/settings` | アカウント設定 | 登録者のみ（ゲストは `/account` へ移る） | `app.html` |
| `/account/deletion` | 退会 | セッションあり（なければログインへの案内） | `app.html` |
| `/supporter`、`/account/supporter` | Premium の案内と契約管理 | 凍結中は 404 | — |
| `/terms`、`/privacy` | 利用規約、プライバシーポリシー | ゲスト可 | Worker が全文を差し込む |
| `/updates`、`/updates/:id` | お知らせ一覧と詳細 | ゲスト可 | `app.html` |
| `/feedback` | 不具合・ご意見の送信 | ゲスト可 | `app.html` |
| `/admin/*` | 管理画面 | 管理者のみ | 別アプリ |

- **根拠**: `apps/web/src/app/router.tsx:99`、`apps/web/src/app/router.tsx:302`、`apps/worker/src/publicAssets.ts:43`、`packages/protocol/src/games.ts:24`、`packages/protocol/src/playerProfiles.ts:62`、`apps/web/src/features/matchmaking/paths.ts:4`、`apps/web/src/features/lobby/useMobileLobby.ts:16`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: `gameId` は `four-reversi`、`four-shogi`、`reversi`、`shogi`、`gomoku`、`four-gomoku` の 6 つで、この順がゲーム選択の表示順です。練習対局のパスは大文字小文字を区別します。URL はすべて外部から共有されているので変えないでください。

## 各画面

### ホーム（総合ロビー） `/`

- ブランドの見出し（マークとワードマーク）、紹介文、公式 X（`@tetraboard`）へのリンク、今日のパズルのカード、大会の案内帯、ゲーム一覧、公開ルーム、大会一覧、最近の対局、フッターの順に並べます。
- ゲーム一覧の 4 ゲーム（レート戦のあるゲーム）には本人のレートとレート戦の受付状態を出します。未登録の人には「ログインすると自分のレートを確認できます」を出します。
- 公開ルームの「ルームを作る」はゲーム選択のダイアログを開き、選んだロビーへ移って作成ダイアログを開きます。参加はその場でダイアログ、観戦は `?watch=1` 付きでルームへ移ります。レート戦の部屋はレート戦の画面へ、大会の部屋は大会へ移ります。
- フッターに「不具合・ご意見」（`/feedback` へのリンク）を置きます。
- PC とスマホ: 767px 以下では大会一覧を最近の対局の下へ移します（PC は大会一覧が先）。ゲーム一覧は 768px 以上 3 列、767px 以下 2 列です。
- 中身の仕様は [play.md](play.md)、[community.md](community.md)、[premium-puzzle-settings.md](premium-puzzle-settings.md) にあります。
- **根拠**: `apps/web/src/features/lobby/GeneralLobbyPage.tsx:43`、`apps/web/src/features/lobby/GeneralLobbyPage.tsx:60`、`apps/web/src/features/lobby/GeneralLobbyPage.tsx:100`、`README.md:78`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: スマホかどうかは JavaScript の `matchMedia("(max-width: 767px)")` で決め、並び順そのものを変えています（CSS だけの切り替えではありません）。

### ゲームロビー `/games/:gameId`

- 「CPUと遊ぶ」（練習対局のダイアログ）、「公開ルームを作る」、レート戦のある 4 ゲームでは「レート戦」を出します。レート戦は `?matchmaking=1` を付けて同じ URL でダイアログを開きます。
- 公開ルーム、ランキング、最近の対局、みんなの投稿のプレビュー、大会一覧、ロビーのお知らせ、ゲームの紹介（検索向けの紹介文と同じ部品）、フッターを出します。
- 「遊び方」でルール説明のダイアログを開きます。四人将棋だけは紹介にルールページと大会一覧へのリンクがあります。
- PC とスマホ: 767px 以下ではロビー専用のヘッダー（`MobileLobbyHeader`）と、上部に固定する 4 つのタブ「対局」「ランキング」「投稿」「大会」を出します。タブは `?lobbyTab=` で切り替え、「投稿」はゲーム別の掲示板 `/games/:gameId/posts` へ移ります。PC では全部の節を 1 ページに並べ、`?lobbyTab=` が付いていればその節へスクロールします。400px 以下でレート戦がないときは 2 つのボタンを 1 列にします。
- 旧 URL の `/games/four-reversi/matchmaking` と `/games/shogi/matchmaking` は `?matchmaking=1` 付きのロビーへ置き換えます。
- **根拠**: `apps/web/src/features/lobby/LobbyView.tsx:57`、`apps/web/src/features/lobby/MobileLobbyHeader.tsx:10`、`apps/web/src/features/lobby/MobileLobbyHeader.tsx:93`、`apps/web/src/app/router.tsx:189`、`README.md:215`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 中身は [play.md](play.md) と [games.md](games.md) にあります。

### 練習対局 `/games/:gameId/practice`

- CPU との対局をブラウザの中だけで行います（記録しません）。ヘッダーと下部ナビを出しません。
- PC とスマホ: 767px より広いと盤とルーム情報を並べ、767px 以下はタブで切り替えます。
- 中身は [cpu-ai-tools.md](cpu-ai-tools.md) と [play.md](play.md) にあります。
- **根拠**: `apps/web/src/app/router.tsx:105`、`apps/web/src/features/practice/PracticeRoomShell.tsx:62`、`apps/web/src/shared/siteNavigation.ts:16`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: ルームの PC 表示は 1280px 以上ですが、練習対局は 768px 以上で PC 表示になり、境目が違います。

### ルーム `/rooms/:id` と棋譜 `/matches/:matchId`、`/account/matches/:matchId`

- ルームは待機、対局、観戦、終局後の結果と再戦を 1 画面で行います。ヘッダー、下部ナビ、フッターを出しません。
- PC とスマホ: 1280px 以上では左に盤とプレイヤー、右 360px にルーム情報、状態、チャットを並べます。1279px 以下は「盤面」「ルーム」「チャット」のタブを下に出し、盤面タブ以外を見ているときに自分の手番なら「手番」の印を出します。767px 以下ではプレイヤーカードの高さを 60px から 48px にし、盤の周りの配置を 2 列にします。
- エラー画面は中央に案内文、「ロビーへ」（四人リバーシのロビー）、「不具合・ご意見」を出します。棋譜のエラーは「再試行」と「ロビーへ戻る」（公開棋譜）または「マイページへ戻る」（本人の棋譜）を出します。
- 中身は [play.md](play.md) と [realtime.md](realtime.md) にあります。
- **根拠**: `apps/web/src/features/room/useRoomDesktop.ts:2`、`apps/web/src/features/room/RoomLayout.tsx:9`、`apps/web/src/features/room/RoomLayout.tsx:75`、`apps/web/src/features/room/RoomPage.tsx:77`、`apps/web/src/features/room/MatchReplayPage.tsx:65`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: ルームのエラーから戻る先は常に四人リバーシのロビーで、開いていたルームのゲームではありません。

### 四人将棋のルール `/games/four-shogi/rules` と利用ガイド `/how-to-play`

- ルールページは初期配置、駒の動き、成れる区域の図、勝ち方のコツ、よくある質問、四人将棋で遊ぶと大会一覧へのリンクを載せます。
- 利用ガイドは「TetraBoardの使い方」として 8 章（ゲームを選ぶ、CPUと遊ぶ、友達を招待する、公開ルームに参加・観戦する、対局画面を使う、対局の記録を見る、大会に参加する、アカウントと設定）と目次、11 枚のスクリーンショット（スマホ 9 枚、PC 2 枚）を出します。ホームの「ゲーム一覧」見出しの横の「遊び方ガイド」とゲーム紹介の「詳しい遊び方を見る」から入ります。
- どちらも JavaScript なしで本文を読めるよう、ビルド時に本文入りの HTML を作ります。プロフィール未設定でも開けます。
- **根拠**: `apps/web/src/features/lobby/FourShogiRulesPage.tsx:70`、`apps/web/src/features/help/HowToPlayPage.tsx:13`、`apps/web/src/features/help/helpScreenshots.ts:1`、`apps/web/build/renderPublicLobby.tsx:131`、`README.md:578`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: スクリーンショットは手で撮った WebP で、作り直すと見た目が変わるので撮り直しが要ります。

### 掲示板 `/posts`、`/games/:gameId/posts`、`/posts/:number`

- 全ゲームの一覧、ゲーム別の一覧、投稿の詳細です。共通ナビの「掲示板」は `/posts` を開きます。詳細の URL は数字の正規形へ 308 で揃えます。
- 中身は [community.md](community.md) にあります。
- **根拠**: `apps/web/src/app/router.tsx:140`、`apps/worker/src/publicAssets.ts:140`、`apps/web/src/shared/siteNavigation.ts:4`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### 大会 `/tournaments`、`/tournaments/:id`

- 一覧は開催中、次回、過去に分けた全ゲームの大会です。詳細はエントリー、対局、順位、大会チャットです。
- `/tournaments` はアカウントの枠（ヘッダー、下部ナビ、フッター、プロフィール未設定の強制移動）の外にあり、ヘッダーもフッターもない一覧だけの画面です。
- 詳細ページのヘッダーのロゴは、ホームではなくその大会のゲームのロビーへ戻ります。
- 対戦相手が揃うと、タブの題名の先頭に「【対戦相手が集まりました】」を付けます。
- 中身は [play.md](play.md) にあります。
- **根拠**: `apps/web/src/app/router.tsx:82`、`apps/web/src/features/tournaments/TournamentListPage.tsx:4`、`apps/web/src/features/tournaments/TournamentPage.tsx:271`、`apps/web/src/features/tournaments/TournamentPage.tsx:594`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 一覧ページに戻る導線（ヘッダー）がないのは意図か不明です（下の「見直し候補」）。

### 今日のパズル `/daily`、`/daily/:number`

- 今日の 4 問（将棋、四人将棋、リバーシ、五目並べ）を解く画面です。登録者は結果を記録します。
- 本番は配信を止めています（`DAILY_PUZZLE_ENABLED` が本番 `false`、開発 `true`）。止めている間、ホームのカードと入口は出ず、URL を開くと共通の SPA を返します。
- 中身は [premium-puzzle-settings.md](premium-puzzle-settings.md) にあります。
- **根拠**: `apps/web/src/app/router.tsx:101`、`apps/worker/src/publicAssets.ts:94`、`apps/worker/wrangler.jsonc:78`、`apps/worker/wrangler.jsonc:167`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### プレイヤーページ `/players/:profileId`、`/users/@:username`

- 公開プロフィール、戦績、対局履歴、優勝歴を見られます。`@` は `%40` でも受けます。
- 中身は [account-auth.md](account-auth.md) にあります。
- **根拠**: `apps/web/src/app/router.tsx:265`、`packages/protocol/src/playerProfiles.ts:62`、`apps/web/src/features/players/PublicPlayerPage.tsx:108`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### ログインとアカウント `/login`、`/account/*`

- `/login` は Google、Discord、X（Worker が設定済みのときだけ）でのログインです。登録者が開くと `/account` か `/account/setup` へ移ります。管理画面から来たときは `?destination=admin` が付きます。
- `/account` はマイページです。プロフィール、ゲームの切り替え、シングルスとダブルスのタブ、戦績、対局履歴を出します。768px 以上は「アカウント設定」をヘッダーのメニューから開き、767px 以下はマイページにボタンを出します。1024px 以上で戦績（560px）と履歴を横に並べます。
- `/account/settings` はログイン方法の連携と「アカウントの削除」への入口、`/account/deletion` は再認証付きの退会です。
- 画面の枠は共通の `AccountPageShell`（幅 600px の 1 列、下に規約のリンクと「ロビーへ」）です。マイページだけは幅の広いプロフィール用の配置です。
- 中身は [account-auth.md](account-auth.md) にあります。
- **根拠**: `apps/web/src/features/account/AccountPages.tsx:122`、`apps/web/src/features/account/AccountPages.tsx:210`、`apps/web/src/features/account/AccountPages.tsx:340`、`apps/web/src/features/account/AccountSettingsPage.tsx:32`、`apps/web/src/features/account/AccountPageShell.tsx:11`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: `AccountPageShell` の「ロビーへ」の既定の行き先は四人リバーシのロビーで、規約ページだけ `/` を渡しています。

### Premium `/supporter`、`/account/supporter`

- Premium の凍結中（ADR 0025）はルートを登録せず、Worker も 404 を返します。定数 `supporterPagesPublished` を `true` にすると両方が開きます。
- 中身は [premium-puzzle-settings.md](premium-puzzle-settings.md) にあります。
- **根拠**: `apps/web/src/app/router.tsx:230`、`apps/worker/src/publicAssets.ts:51`、`packages/protocol/src/supporter.ts:105`
- **区分**: Tetra 共通候補（課金）
- **引き継ぎの注意**: 凍結中も Web と Worker の両方に分岐のコードが残っています。

### 規約 `/terms`、`/privacy`

- 全文を出します。中身と版は [seo-brand-legal.md](seo-brand-legal.md) にあります。
- **根拠**: `apps/web/src/app/router.tsx:125`、`apps/worker/src/publicAssets.ts:221`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: 特になし

### お知らせとフィードバックの入口

- お知らせ:
  - ヘッダーのベル（すべての共通ヘッダー）でお知らせの一覧のダイアログを開きます。未読があると読み上げ名が「お知らせ（未読あり）」になります。
  - ホーム、ゲームロビー、利用ガイド、大会の詳細のフッターに `/updates` へのリンクがあります。
  - ゲームロビーの上部にロビー向けのお知らせを出します。
  - `/updates` は 1 ページずつ `?cursor=` で送る一覧、`/updates/:id` は詳細です。
- フィードバック:
  - ホームのフッターは `/feedback` へのリンクです。
  - ゲームロビーのフッター、ルーム情報、ルームと棋譜のエラー画面はダイアログで開きます。
  - 対局後の星評価のダイアログもあります。
- 中身は [community.md](community.md) と [premium-puzzle-settings.md](premium-puzzle-settings.md)（通知）にあります。
- **根拠**: `apps/web/src/features/notifications/NotificationBell.tsx:27`、`apps/web/src/features/lobby/LobbyFooter.tsx:10`、`apps/web/src/features/updates/UpdatesPage.tsx:59`、`apps/web/src/features/feedback/FeedbackEntry.tsx:24`、`apps/web/src/features/lobby/GeneralLobbyPage.tsx:145`、`README.md:602`
- **区分**: Tetra 共通候補（運営、通知）
- **引き継ぎの注意**: ホームだけはフッターがダイアログでなくページへのリンクで、ゲームロビーと入口の形が違います。

### 旧 URL と転送

| 来た URL | 返すもの |
| --- | --- |
| `/profile` | `/account` へ 302 |
| `/games/game-*`、`/guest/name` | `/games/four-reversi` へ 302 |
| `/lobby/chat`、`/lobby/chat/reports`（`/api` なし） | 404 |
| `/index.html` | `/` へ 308 |
| 公開ページの末尾スラッシュ、`/…/index.html` | 正規 URL へ 308 |
| `/posts/:number` の別表記 | 正規の数字の URL へ 308 |
| `/api` 以外への `Upgrade` 付き要求、GET と HEAD 以外の要求 | `Upgrade` 付きは 404、それ以外は 405 |

- **根拠**: `apps/worker/src/worker.ts:118`、`apps/worker/src/worker.ts:148`、`apps/worker/src/publicAssets.ts:120`、`apps/worker/src/publicAssets.ts:178`、`apps/worker/src/publicAssets.ts:223`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 外部に出回っている旧 URL を受けるためのものです。転送の状態コード（302 と 308）を揃えていません。

### 管理画面 `/admin/*`

- 別の React アプリ（`basename="/admin"`）です。URL は `/admin/kpi`（`/admin` はここへ移る）、`/admin/users`、`/admin/rooms`、`/admin/lobby-chat`、`/admin/board`、`/admin/feedback`、`/admin/feedback/:id`、`/admin/announcements`、`/admin/announcements/new`、`/admin/announcements/:id`、`/admin/tournaments`、`/admin/tournaments/new`、`/admin/tournaments/:key` です。知らないパスは `/admin/kpi` へ戻します。
- Worker は HTML とアセットを返す前に管理者かを確かめます。未ログインは `/login?destination=admin`、Google での再ログインが要るときは専用のパスへ 302 で送ります。応答は `no-store` と `noindex, nofollow` です。
- PC は左のメニュー、スマホとタブレットは選択欄でページを選びます。
- 中身は [admin-analytics.md](admin-analytics.md) にあります。
- **根拠**: `apps/admin/src/main.tsx:10`、`apps/admin/src/AdminApp.tsx:80`、`apps/admin/src/AdminNavigation.tsx:30`、`apps/worker/src/worker.ts:122`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: 特になし

## 共通の枠

### ヘッダー

- 共通ヘッダー（`AppHeader`）は、ロビー、アカウント、規約、お知らせ、フィードバック、掲示板、大会の詳細、今日のパズル、プレイヤーページ、利用ガイド、ルールに出します。ルーム、練習対局、棋譜、大会一覧には出しません。
- 左から順に次のものを出します。
  - ロゴ（ホームへのリンク。読み上げ名は画面ごと。例: 「TetraBoard 総合ロビー」）。Premium の人にはロゴの下に「Premium」を出します。
  - メインナビ（PC のみ）。
  - 開催中の大会のリンク「大会開催中」（複数なら「+件数」。429px 以下は文字を隠してトロフィーだけ）。
  - アカウントメニュー（PC のみ）、お知らせのベル、表示・サウンド設定。
- アカウントメニューは状態で変わります。
  - 未ログイン: 「登録・ログイン」。
  - 確認中: 「確認中…」。
  - 失敗: 「再試行」。
  - ログイン中: アバターと名前のドロップダウン（マイページ、アカウント設定、ログアウト）。1023px 以下は名前を隠します。
- 表示・サウンド設定のダイアログは効果音、着手アニメーション、カード上のスタンプ表示、盤の外観を切り替えます（[premium-puzzle-settings.md](premium-puzzle-settings.md)）。
- ヘッダーの高さは 68px（767px 以下は 60px）、幅は最大 1148px です。ゲームのテーマは本文に当て、ヘッダーは大会のリンクだけテーマ色にします。
- **根拠**: `apps/web/src/shared/ui/AppHeader.tsx:17`、`apps/web/src/shared/ui/pageLayout.ts:1`、`apps/web/src/features/account/AccountMenu.tsx:67`、`apps/web/src/shared/ui/BrowserSettings.tsx:100`、`README.md:562`
- **区分**: Tetra 共通候補（UI）
- **引き継ぎの注意**: 特になし

### メインナビと下部ナビ

- 項目は「ホーム」（`/`）、「掲示板」（`/posts`）、直近に開いたゲームのロビー（盤面の小さな絵とゲーム名）です。スマホではこれに「アカウント」を足した 4 つのタブにします。
- 直近ゲームは、ゲームロビーか四人将棋のルールを開いたときに `localStorage` の `tetraboard:last-lobby-game` へ保存します。ない、または壊れていると四人リバーシです。保存できないときはメモリに持ち、別のタブの変更にも追いつきます。対局、観戦、棋譜では変えません。
- 768px 以上はヘッダーの中に横並び（1023px 以下で詰める）、767px 以下は画面下に固定します。下部の余白は safe area を含めて `64px + env(safe-area-inset-bottom)` を本文に確保します。タップ領域は 44px 以上です。
- スマホの「アカウント」の行き先は状態で変わります。
  - 未ログイン: `/login`（戻り先を保存します）。
  - プロフィール未設定: `/account/setup`。
  - それ以外: `/account`。
- 「アカウント」のアイコンは本人のアバターで、ない人は人型のアイコンです。
- ルーム、棋譜、練習対局では両方のナビを出しません。
- **根拠**: `apps/web/src/shared/ui/AppNavigation.tsx:72`、`apps/web/src/shared/ui/AppNavigation.tsx:92`、`apps/web/src/shared/ui/AppNavigation.tsx:98`、`apps/web/src/shared/lastLobbyGame.ts:10`、`apps/web/src/features/account/AccountSession.tsx:775`、`apps/web/src/shared/siteNavigation.ts:16`
- **区分**: Tetra 共通候補（UI）
- **引き継ぎの注意**: 下部ナビは中身の高さを固定値（64px）で見込んでいます。項目を増やすと余白も変える必要があります。

### フッター

- ロビー用のフッター（`LobbyFooter`）は、画面ごとのリンク（ホームは「不具合・ご意見」、ゲームロビーはフィードバックのボタン、利用ガイドは「ホームへ戻る」）、「お知らせ」、利用規約とプライバシーポリシーのリンク、著作権表示「© 2026 （運営者名） · TetraBoard」を出します。ホーム、ゲームロビー、大会の詳細、利用ガイドで使います。
- アカウント系の画面と規約のページは、フッターの代わりに本文の下へ規約のリンクと「ロビーへ」を置きます。
- **根拠**: `apps/web/src/features/lobby/LobbyFooter.tsx:5`、`apps/web/src/features/lobby/LobbyFooter.tsx:15`、`apps/web/src/features/privacy/PrivacyLinks.tsx:3`、`apps/web/src/features/account/AccountPageShell.tsx:66`
- **区分**: Tetra 共通候補（UI）
- **引き継ぎの注意**: 著作権の年は 2026 の固定文字です。

### 読み込み、エラー、404

- 画面の読み込み中は、ロビーと同じ背景の中央にスピナーと案内文（例: 「ロビーを読み込んでいます…」）を出します。ゲームが分かる画面ではそのゲームのテーマ色、分からなければ緑です。
- ビルド時に作った公開ページは、React の準備ができるまで初期 HTML を残します。準備に失敗すると初期 HTML の「読み込んでいます…」を失敗の案内に替え、「再読み込み」を出します。
- 遅延読み込みに失敗したら、移動先が決まってから自動で 1 回だけ再読み込みします。回数は `sessionStorage` の `tetraboard:preload-recovery:auto-reloaded` で数え、タブを閉じるまで 2 回目はしません。2 回目以降や保存できないときは「画面を読み込めませんでした。アプリが更新された可能性があります。再読み込みしてください。」と「再読み込み」を出します。
- そのほかの予期しないエラーは「画面を表示できませんでした。再読み込みしてください。」と「再読み込み」を出し、自動では読み直しません。管理画面は対象外です。
- 404 の出し方は 2 通りです。
  - 直接開いた知らない URL: Worker が `404.html`（「ページが見つかりません。」、6 ゲームのロビーへのリンク、規約のリンク、`noindex,follow`）を HTTP 404 で返します。
  - アプリ内で知らないパスへ移ったとき: 「ページが見つかりません。」と「ロビーへ」（`/`）だけの素の表示です。
- 処理中のボタンは文字とアイコンをスピナーに替え、大きさと読み上げ名を保ちます。一覧の初回取得には動かないスケルトンを出します。
- **根拠**: `apps/web/src/shared/ui/AppPageState.tsx:5`、`apps/web/src/shared/ui/AppErrorPage.tsx:11`、`apps/web/src/shared/preloadRecovery.ts:1`、`apps/web/src/seo/startPublicLobby.ts:5`、`apps/web/build/renderPublicLobby.tsx:184`、`apps/web/src/app/router.tsx:302`、`README.md:64`
- **区分**: Tetra 共通候補（UI）
- **引き継ぎの注意**: アプリ内の 404 にはヘッダーもスタイルもなく、HTTP の 404 と見た目が違います。

### プロフィール未設定のときの強制移動

- ログインしてプロフィールを作っていない人は、多くの画面から `/account/setup` へ移されます。ゲストの統合待ちなら `?guestMerge=1` を付けます。
- 移さない画面は次のとおりです。
  - ホーム、練習対局、規約、退会、利用ガイド、`/supporter`、`/feedback`、四人将棋のルール。
  - 大会の詳細、掲示板、お知らせ、公開棋譜、プレイヤーページ。
  - アカウント設定、決済からの戻り、管理画面向けのログイン。
- ゲームロビーとルームは移す対象です。
- **根拠**: `apps/web/src/features/account/AccountSession.tsx:702`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: 移さない画面の一覧はパスの直書きです。画面を足すたびに見直しが要ります。

### 画面に戻ったときの読み直し

- 別のタブやウィンドウから戻っただけでは、表示中の値を読み込み中や空に戻しません。裏で読み直し、同じなら表示を変えません。失敗しても表示を残します。
- 本人の確認は、前回から 60 秒以上たっているときだけ行います。10 秒応答がなければ表示を残し、「再試行」を出しません。別のタブでログインやログアウトがあれば 60 秒を待たずに確かめます。
- 値ごとの間隔は次のとおりです。
  - 総合ロビーのレート: 60 秒。
  - 公開ルーム一覧: すぐ。表示中は 10 秒ごと。
  - 大会: すぐ。表示中は 5 秒ごと。
  - お知らせの未読: 30 秒。表示中は 30 秒ごと。
  - ルームと対局: すぐに最新の状態を取り直します。
- 再読み込み、戻るボタンでの復元、オフラインからの復帰は対象外です。
- **根拠**: `docs/specs/refresh-on-return.md:15`、`docs/specs/refresh-on-return.md:36`、`apps/web/src/features/account/AccountSession.tsx:53`、`apps/web/src/features/lobby/useLobbyGameRatings.ts:8`、`apps/web/src/features/notifications/NotificationProvider.tsx:25`、`apps/web/src/features/lobby/useGeneralLobbyRooms.ts:144`
- **区分**: Tetra 共通候補（UI、認証）
- **引き継ぎの注意**: 決定は ADR 0019 にあります。サポーター資格の確認は本人の確認と別の間隔です（[premium-puzzle-settings.md](premium-puzzle-settings.md)）。

### 共通 UI 部品

- `apps/web/src/shared/ui` に HeroUI を包んだ部品を置きます。主なものは次のとおりです。
  - ボタン: `AppButton`、`AppButtonLink`。見た目は primary、secondary、quiet、danger、大きさは default と compact です。
  - 入力、カード、ダイアログ: `AppTextField`、`AppCard`、`AppActionCard`、`AppDialog`。ダイアログを開くと背景の `#root` を 3px ぼかします。
  - タブ、選択: `AppTabs`、`AppRadio`、`AppSelectTrigger`。
  - アバター、アイコン、バッジ: `AppAvatar`（金色の枠を含む）、`AppIcon`（自作の SVG アイコン）、`GameBadge`、`MatchKindBadge`。
  - 状態の表示: `AppSkeleton`、`AppPendingIndicator`、`AppToastRegion`、`AppPageState`。
  - 一覧と見出し: `AppHorizontalScrollButtons`（横スクロールの矢印）、`AppSectionHeading`。
  - ブランド: `BrandMark`、`BrandWordmark`、`HeaderBrand`。
  - 盤の外観の選択: `BoardAppearance*`。
- 管理画面は別の部品（lucide のアイコンなど）を使い、この部品を共有しません。
- **根拠**: `apps/web/src/shared/ui/AppButton.tsx:6`、`apps/web/src/shared/ui/AppDialog.tsx:6`、`apps/web/src/shared/theme.css:203`、`apps/admin/src/AdminNavigation.tsx:30`、`README.md:566`
- **区分**: Tetra 共通候補（UI）
- **引き継ぎの注意**: 盤の外観の部品はゲーム固有なので、共通パッケージへ入れるときは分けます。

### スタイル（色、フォント、テーマ）

- Tailwind v4 と HeroUI です。CSS は共通テーマ、最小のリセット、背景と石の陰影、ダイアログのぼかし、アニメーションに限り、ページ別の CSS は持ちません。
- 既定のテーマ（緑）の主な色:

  | 名前 | 値 |
  | --- | --- |
  | ブランド | `#278455` |
  | 文字 | `#19251f` |
  | 弱い文字 | `#65736c` |
  | 線 | `#dfe7e2` |
  | 危険 | `#dc4c50` |
  | フォーカス | `#236fce` |

- 角丸は操作部品 10px、パネル 16px、ダイアログ 20px です。
- ゲームのテーマは 4 種類です。
  - 四人将棋: 金茶。ブランド `#916200`、主色 `#f2bc3b`。
  - 将棋: 四人将棋のテーマに重ねる。ブランド `#856216`。
  - リバーシ: 緑。ブランド `#2b8558`。
  - 五目並べと四人五目並べ: 紫。ブランド `#6d28d9`。
  - 四人リバーシは既定の緑です。
- ゲームを見分ける色（`--color-game-*`）は表示中のテーマに関係なく使います。
- 文字は OS の書体（`-apple-system`、`BlinkMacSystemFont`、`Segoe UI`、`Noto Sans JP`）の 15px、行間 1.6 です。Web フォントは Google のログインボタン用の Google Sans だけです。
- ダークモードはありません。OS をダークにしても変わりません。
- **根拠**: `apps/web/src/shared/theme.css:1`、`apps/web/src/shared/theme.css:9`、`apps/web/src/shared/theme.css:70`、`apps/web/src/shared/theme.css:154`、`apps/web/src/shared/ui/appTheme.ts:3`、`docs/specs/logo.md:33`
- **区分**: Tetra 共通候補（UI）
- **引き継ぎの注意**: テーマ名とゲームの対応が一対一ではありません（将棋は 2 つのクラスを重ね、四人リバーシは既定）。

### PC とスマホの切り替え幅

| 幅 | 変わるもの |
| --- | --- |
| 767px 以下 | 下部ナビ、ヘッダーのアカウントメニューを隠す、ヘッダー 60px、ロビーのタブ、ホームの並び替え、ゲーム一覧 2 列、公開ルーム 1 列、練習対局のタブ、プレイヤーカード 48px |
| 1023px 以下 | ヘッダーのナビを詰める、アカウントメニューの名前を隠す、ロゴを小さくする |
| 1279px 以下 | ルームと棋譜をタブ表示にする |
| 1024px 以上 | マイページの戦績と履歴を横に並べる |
| 650px 以下 | 本文の左右の余白を 24px から 20px にする |
| 429px 以下 | 「大会開催中」の文字を隠す |
| 400px 以下 | ロビーの 2 つの開始ボタンを 1 列にする（レート戦がないとき） |

- **根拠**: `apps/web/src/shared/ui/AppNavigation.tsx:98`、`apps/web/src/shared/ui/AppHeader.tsx:91`、`apps/web/src/shared/ui/pageLayout.ts:1`、`apps/web/src/features/room/useRoomDesktop.ts:2`、`apps/web/src/features/lobby/LobbyView.tsx:201`
- **区分**: Tetra 共通候補（UI）
- **引き継ぎの注意**: 境目は CSS のクラスと JavaScript の `matchMedia` の両方に直書きで散らばっています（767px の CSS 指定は 100 か所を超えます）。

## 食い違い・未決・見直し候補

### docs と実装の食い違い

- README は共通ヘッダーを「大会ページ」へ付けるとしています。しかし実装の `/tournaments` にはヘッダーもナビもフッターもありません。付けるのは詳細の `/tournaments/:id` だけです。（`README.md:564`、`apps/web/src/features/tournaments/TournamentListPage.tsx:4`）
- README のヘッダーの説明（ロゴ、ホーム、掲示板、直近ゲーム、アカウント、設定）には、お知らせのベルと「大会開催中」のリンクがありません。（`README.md:564`、`apps/web/src/shared/ui/AppHeader.tsx:67`、`apps/web/src/shared/ui/AppHeader.tsx:100`）

### 未決

- `/tournaments` にヘッダーがないことが意図かどうかは、資料にありません。（`apps/web/src/features/tournaments/TournamentListPage.tsx:4`）
- ルームのエラーから戻る先を、開いていたゲームではなく四人リバーシのロビーにしている理由は、資料にありません。（`apps/web/src/features/room/RoomPage.tsx:103`）

### 見直し候補

- SPA として配る URL を、ルーターと Worker の許可リストの 2 か所で持っています。（`apps/web/src/app/router.tsx:81`、`apps/worker/src/publicAssets.ts:43`）
- アプリ内の 404 は、ヘッダーもスタイルもない 2 行の表示です。（`apps/web/src/app/router.tsx:302`）
- プロフィール未設定のときに移さない画面を、パスの直書きで持っています。（`apps/web/src/features/account/AccountSession.tsx:702`）
- 画面幅の境目が、PC 表示に切り替わる幅でも画面ごとに違います。ルームは 1280px、練習対局は 768px です。（`apps/web/src/features/room/useRoomDesktop.ts:2`、`apps/web/src/features/practice/PracticeRoomShell.tsx:62`）
- 旧 URL の転送で 302 と 308 が混ざっています。（`apps/worker/src/worker.ts:148`、`apps/worker/src/publicAssets.ts:137`）
- `apps/web/tournamentMock.html` は開発時だけの大会 UI のモックで、本番には出ません。作り直しでは持っていかなくてよい候補です。（`apps/web/tournamentMock.html:7`、`docs/development.md:705`）
