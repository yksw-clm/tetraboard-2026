# SEO、OGP、法務ページ、ブランド

検索エンジン向けの配信（title、description、構造化データ、sitemap、robots、noindex の切り替え、ロビーの紹介文）、共有用の OGP（画像と meta）、利用規約とプライバシーポリシー（版、同意の記録、Premium の凍結版）、ブランドの文言とロゴ、アイコンをまとめます。画面の一覧と枠は [screens.md](screens.md) にあります。

## SEO

### 検索の対象にするページ

- 本番で検索の対象（`index,follow`）にするのは次のページです。
  - ビルド時に生成するもの: `/`、6 つのゲームロビー、`/games/four-shogi/rules`、`/how-to-play`。
  - Worker が書き換えるもの: `/tournaments`、公開済みの大会の詳細 `/tournaments/:id`、条件を満たす掲示板の投稿 `/posts/:number`、今日のパズル（配信が有効なとき）。
- それ以外の画面は HTML の `meta robots` と HTTP の `X-Robots-Tag` の両方で `noindex, follow` にします。対象はルーム、棋譜、ログイン、アカウント、お知らせ、フィードバック、掲示板の一覧、プレイヤーページ、規約、404 などです。
  - 管理画面は `noindex, nofollow` です。
  - 今日のパズルの画像は `X-Robots-Tag: noindex` です。
- 掲示板の投稿を対象にする条件は、次をすべて満たすことです。
  - 本番であること。
  - 削除されていないこと。
  - 投稿から 24 時間たっていること。
  - 返信が 1 件以上あるか、本文が 50 文字（書記素で数える）以上であること。
- 正規 URL は `https://tetraboard.net` の下の末尾スラッシュなしです。末尾スラッシュと `/…/index.html` はクエリを保って 308 で正規 URL へ転送します。
- noindex をアクセス制御の代わりにしません。
- **根拠**: `apps/worker/src/publicAssets.ts:26`、`apps/worker/src/publicAssets.ts:33`、`apps/worker/src/publicAssets.ts:171`、`apps/worker/src/tournamentPages.ts:193`、`apps/worker/src/boardPages.ts:145`、`packages/contexts/community/src/domain/board.ts:1`、`packages/contexts/community/src/domain/board.ts:12`、`apps/worker/src/dailyPuzzleOgp/html.ts:43`、`README.md:237`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 検索の対象かどうかを、ビルド時の値（下の `VITE_SEARCH_INDEXABLE`）と Worker の実行時の値（`APP_ORIGIN` が本番か）の 2 つで決めています。

### noindex の切り替え（環境ごと）

- ビルド時の環境変数は次の 2 つです。
  - `VITE_PUBLIC_ORIGIN`: canonical と OGP の URL の起点。既定は `https://tetraboard.net`。
  - `VITE_SEARCH_INDEXABLE`: `"false"` のときだけ検索の対象外。既定は対象。
- 開発のビルドは `VITE_PUBLIC_ORIGIN` を開発の URL、`VITE_SEARCH_INDEXABLE=false` にします。すると次のように変わります。
  - ビルド時に生成するページが `noindex,follow` になります。
  - `robots.txt` から sitemap の行が消えます。
  - `sitemap.xml` は中身のない `urlset` になります。
- Worker は `APP_ORIGIN` が `https://tetraboard.net` のときだけ、次のものを検索の対象にします。
  - 大会のページ。
  - 掲示板の投稿。
  - 今日のパズル。
  - sitemap への大会の追記と `/sitemap-posts.xml`（本番以外では 404）。
- 開発の Worker は、101 以外のすべての応答に `X-Robots-Tag: noindex, nofollow` を付けます。
- 画面の中で移ったときは、ブラウザ側で `robots` を付け直します。`VITE_SEARCH_INDEXABLE` が対象で、かつそのページの meta 情報があるときだけ `index,follow` です。
- **根拠**: `apps/web/src/seo/lobbyMetadata.ts:3`、`package.json:21`、`.github/workflows/ci.yml:125`、`apps/web/build/renderPublicLobby.tsx:61`、`apps/web/build/renderPublicLobby.tsx:251`、`apps/worker/src/worker.ts:170`、`apps/worker/src/publicAssets.ts:219`、`apps/web/src/seo/pageMetadata.ts:188`、`docs/runbooks/deploy.md:46`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 開発のビルドを本番に出すと、ビルド時に生成したページが noindex のまま公開されます。ビルドの環境変数と配信先が合っていることを、デプロイ後の確認スクリプト（`scripts/checkDeployment.ts`）で確かめています。

### title と description

- ページごとの値（ブランド名はどれも `TetraBoard`）:

  | ページ | title |
  | --- | --- |
  | `/` | `TetraBoard \| 四人将棋・四人リバーシをブラウザで無料対戦` |
  | 四人将棋 | `四人将棋（4人将棋）をブラウザで無料対戦｜登録不要 \| TetraBoard` |
  | 四人リバーシ | `四人リバーシ（4人オセロ）をブラウザで無料対戦 \| TetraBoard` |
  | 四人五目並べ | `四人五目並べをブラウザで無料対戦 \| TetraBoard` |
  | 将棋 | `将棋ゲームを無料で2人対戦｜オンライン・Webブラウザで友達と・登録不要 \| TetraBoard` |
  | 五目並べ | `五目並べを無料で2人対戦｜オンライン・Webブラウザで友達と・登録不要 \| TetraBoard` |
  | リバーシ | `リバーシを無料でオンライン対戦｜友達と2人・CPU戦・登録不要 \| TetraBoard` |
  | 四人将棋のルール | `四人将棋のルール｜駒の動き・成り・禁じ手を図で解説｜TetraBoard` |
  | `/how-to-play` | `遊び方ガイド｜CPU対戦・友達の招待・大会への参加 \| TetraBoard` |
  | `/tournaments` | `大会一覧｜TetraBoard` |
  | `/tournaments/:id` | `大会名｜TetraBoard`。結果確定後は `大会名 結果｜TetraBoard` |
  | `/posts/:number` | `本文の先頭30文字｜ゲーム名の掲示板 \| TetraBoard`。削除済みは `削除された投稿｜…` |
  | `/rooms/:id` | `ゲーム名のルーム \| TetraBoard`。ルームが分からないときは `TetraBoard \| ブラウザでボードゲーム` |
  | `/matches/:id` | `ゲーム名の対局結果 \| TetraBoard` |
  | `/daily/:number` | `今日のパズル #回数（月/日） \| TetraBoard`。`/daily` は `今日のパズル \| TetraBoard` |
  | `/terms`、`/privacy` | `利用規約 \| TetraBoard`、`プライバシーポリシー \| TetraBoard` |
  | プレイヤーページ | `プレイヤーページ \| TetraBoard` |
  | 上記以外 | `TetraBoard` |

- description は次の場所に定義があります。
  - ロビー、ルール、利用ガイド: `lobbyMetadata.ts` などの定数。
  - 大会: 状態で文を変えます（開催前、開催中、結果確定後）。
  - 投稿: 本文の先頭 120 文字です。
  - ルーム、棋譜、今日のパズル: 固定の文です。
- 区切りの記号は、半角の ` | ` と全角の `｜` がページごとに混ざっています。上の表は今の文字列をそのまま写しています。
- 静的なページの `lastModified` は、内容を変えた日を手で `YYYY-MM-DD` に書き換えます。sitemap の `lastmod` はこの値から作ります。
- タブの題名だけを一時的に変える場面が 2 つあります。
  - ルームに参加者が来たとき: `(人数) 参加者が来ました`。
  - 大会で対戦相手が揃ったとき: 先頭に `【対戦相手が集まりました】`。
- **根拠**: `apps/web/src/seo/lobbyMetadata.ts:15`、`apps/web/src/seo/lobbyMetadata.ts:106`、`apps/web/src/seo/fourShogiRulesMetadata.ts:1`、`apps/web/src/seo/howToPlayMetadata.ts:3`、`packages/protocol/src/tournamentPages.ts:10`、`packages/protocol/src/tournamentPages.ts:31`、`packages/protocol/src/boardPages.ts:8`、`packages/protocol/src/roomSharing.ts:31`、`packages/protocol/src/matchSharing.ts:148`、`apps/worker/src/dailyPuzzleOgp/html.ts:24`、`apps/web/src/seo/pageMetadata.ts:208`、`apps/web/src/features/room/useRoomJoinNotice.ts:62`、`README.md:227`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: title の語順と別表記（「4人将棋」「4人オセロ」、リバーシの title に「オセロ」を入れないこと）は README で決めた検索向けの方針です。勝手に揃え直さないでください。

### 構造化データ（JSON-LD）

- 初期 HTML の `head` に JSON-LD を 1 件入れます。`<` は `<` に置き換えます。
- ページごとの型:
  - `/`: `WebSite`（名前は `TetraBoard`）。
  - 6 ロビー、ルール、利用ガイド、大会一覧、大会の詳細: `BreadcrumbList`。先頭は「ホーム」で、各項目の URL は canonical です。
  - 将棋と五目並べのロビー: `BreadcrumbList` と、表示中のよくある質問と同じ `FAQPage` を `@graph` にまとめます。四人将棋、四人リバーシ、リバーシもよくある質問を表示しますが、`FAQPage` は出しません。
  - 公開中の投稿の詳細: `DiscussionForumPosting`。投稿者、日時、本文、いいねの数、最初の 50 件の返信を入れます。
- 画面の中で別のページへ移ったら、前のページの JSON-LD を消します。
- **根拠**: `packages/protocol/src/structuredData.ts:1`、`apps/web/build/renderPublicLobby.tsx:117`、`apps/worker/src/tournamentPages.ts:113`、`packages/protocol/src/boardPages.ts:34`、`apps/web/src/seo/pageMetadata.ts:106`、`README.md:235`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### sitemap と robots.txt

- `robots.txt` はすべてのクロールを許可します。本番は `Sitemap:` の行で `/sitemap.xml` と `/sitemap-posts.xml` を案内します。
- `/sitemap.xml` は 2 段で作ります。
  - ビルド時: 9 件の静的な URL（`/`、6 ロビー、ルール、利用ガイド）。
  - 本番の Worker: 配信時に `/tournaments` と公開済みの大会の詳細を足します。大会の `lastmod` は、行の更新、結果の確定、過ぎた開始と終了の時刻のうち最も新しい日です。一覧の `lastmod` はその最大値です。読み取りに失敗したら静的な 9 件だけを返します。
- `/sitemap-posts.xml` は本番だけです。検索の対象の投稿を新しい順に最大 50,000 件載せます。`lastmod` は投稿、返信、返信の削除のうち最も新しい日です。読み取りに失敗すると 503 を返します。
- `/daily` は検索の対象ですが、sitemap には載せていません。
- **根拠**: `apps/web/build/renderPublicLobby.tsx:251`、`apps/web/build/renderPublicLobby.tsx:252`、`apps/worker/src/tournamentPages.ts:205`、`apps/worker/src/boardPages.ts:157`、`apps/worker/src/sitemap.ts:3`、`docs/specs/board.md:197`、`docs/specs/tournament.md:26`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 大会と投稿の読み取りには 1.5 秒の期限があります（`readWithinDeadline`）。

### 初期 HTML の生成

- `vite build` の後に `generatePublicLobbies.ts` を実行し、Vite が出力した `index.html`（ハッシュ付きの JS と CSS の参照）を型紙にして次のものを書き出します。
  - 6 ロビーの `/games/:gameId/index.html`、ルール、利用ガイド。
  - トップの `index.html`。
  - `404.html`。
  - `app.html`（型紙に `noindex,follow` を足したもの）。
  - `robots.txt`、`sitemap.xml`。
  - 生成物は Git で管理しません。
- 初期 HTML には `data-public-lobby` の印、見出し、紹介、全ロビーへの通常のリンク、規約のリンク、「読み込んでいます…」と「再読み込み」、`noscript` の案内を入れます。認証、ルーム一覧、ランキングは入れません。
- React は遅延ルートの準備ができてから初期 HTML を置き換えます（[screens.md](screens.md) の「読み込み、エラー、404」）。
- Worker が書き換えるページ（大会、投稿）も、`app.html` の `#root` に本文の HTML を入れ、`data-public-lobby` の印を付けます。
- **根拠**: `apps/web/build/generatePublicLobbies.ts:28`、`apps/web/build/generatePublicLobbies.ts:53`、`apps/web/build/renderPublicLobby.tsx:47`、`apps/worker/src/boardPages.ts:112`、`apps/worker/src/tournamentPages.ts:163`、`apps/web/src/seo/startPublicLobby.ts:5`、`docs/development.md:720`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: SvelteKit で作り直すなら、この仕組みは SSR か事前描画に置き換わります。ただし「認証やルーム一覧を初期 HTML に入れない」と「失敗しても本文と再読み込みを残す」は守ってください。

### ロビーの検索向け紹介文

- 各ゲームロビーの下、フッターの前に紹介のカードを常に出します。同じ部品（`GameIntroduction`）を、初期 HTML と React の画面の両方で使います。
- 中身は 3 か所から組み立てます。
  - `lobbyMetadata` の概要（`overview`）と主要ルール（`rules`）。
  - `lobbyQuestions` のよくある質問。
  - ゲームのカタログの定員と、モードの有無。
- よくある質問のある 5 ゲーム（四人将棋、四人リバーシ、五目並べ、リバーシ、将棋）は白い背景のカードに次の順で出します。
  1. 「ゲーム概要」（将棋と五目並べは独自の見出し）。
  2. 「ひとりでCPUと遊ぶ」（番号付きの手順）。
  3. 友人や友達との遊び方（番号付きの手順）。
  4. 「TetraBoardの主要ルール」。
  5. 「よくある質問」。
  6. 「詳しい遊び方を見る」（`/how-to-play` へ）。
- 四人五目並べは「ゲーム概要」「遊び始め方」「主要ルール」の 3 節です。
- 四人将棋だけは「ルールを詳しく見る」と「大会の日程と結果」のリンク、ほかは「詳しいルールはロビー上部の「遊び方」で確認できます。」を出します。
- 開始手順の CPU の人数（定員 − 1）、モードの選択の有無、「友達」と「友人」の言い分けは、定員とモードから出し分けます。
- ホームの初期 HTML には `generalLobbyMetadata.description` の文と全ゲームへのリンクを入れます。
- **根拠**: `apps/web/src/seo/GameIntroduction.tsx:17`、`apps/web/src/seo/lobbyQuestions.ts:24`、`apps/web/src/seo/lobbyMetadata.ts:6`、`apps/web/src/features/lobby/LobbyView.tsx:279`、`apps/web/build/renderPublicLobby.tsx:81`、`apps/web/build/renderPublicLobby.tsx:208`、`README.md:217`、`docs/development.md:726`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: ルールの文は各ゲームのルールの正本（[games.md](games.md)）と同じ内容でなければなりません。ルールを変えたら、この紹介も同じ変更で直します。

## OGP

### 共通の作り方

- OGP と X のカードは 1 つの関数（`openGraphTags`）で作ります。
  - 入れるもの: `og:title`、`og:description`、`og:type=website`、`og:url`、`og:image`、`og:image:width=1200`、`og:image:height=630`、`og:image:alt`、`og:site_name=TetraBoard`、`twitter:card=summary_large_image`、`twitter:title`、`twitter:description`、`twitter:image`、`twitter:image:alt`。
  - 使う場所: ビルド時の初期 HTML、Worker の書き換え、画面の中での付け直し。
- 画像の URL は canonical と同じ環境の絶対 URL で、`/assets/ogp/{gameId}.png`、ゲームがなければ `/assets/ogp/tetraboard.png` です。
- 代替説明はゲームの画像なら「{ゲーム名}の盤面とTetraBoardのロゴ」、共通の画像なら「TetraBoardのロゴとボードゲームの盤面」です。
- ページと画像の組み合わせ:
  - 共通の画像: `/`、利用ガイド、大会一覧。
  - そのゲームの画像: ゲームロビー、ルール（四人将棋）、大会の詳細、投稿の詳細、ルーム、棋譜。
- 画面の中で移ると、前の画面の `og:*` と `twitter:*` を消して付け直します。meta 情報のない画面には `og:site_name` だけを残します。
- **根拠**: `packages/protocol/src/roomSharing.ts:48`、`apps/web/src/seo/pageMetadata.ts:182`、`apps/web/src/seo/pageMetadata.ts:220`、`apps/web/src/seo/pageMetadata.ts:233`、`docs/development.md:730`
- **区分**: Tetra 共通候補（UI。共有カードの組み立て）
- **引き継ぎの注意**: 特になし

### 固定の画像

- `apps/web/public/assets/ogp/` に 1200×630 の PNG が 7 枚あります（6 ゲームと `tetraboard.png`）。
- 構成は、テーマ色の背景、左上のマークと「TetraBoard」、大きなゲーム名、「ブラウザですぐ遊べる」、4 色の点、`tetraboard.net`、右に盤面です。
- 人数、名前、募集状態、結果は入れません。対局中や満室でも同じ画像です。
- 作り直すスクリプトはリポジトリにありません。開発文書には、既存の favicon、将棋の盤と駒、エンジンの初期盤面で組み立てたとだけあります。
- **根拠**: `apps/web/public/assets/ogp/four-shogi.png`、`docs/specs/room-sharing.md:78`、`docs/development.md:1012`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 画像を作り直す手順は未確認です。ロゴを差し替えても OGP の画像は古いマークのままです（ADR 0023 で範囲外にしました）。

### ルームの共有 `/rooms/:id?invite=…`

- `invite` がちょうど 1 つあり、ルーム番号と合わせて形が正しいときだけ、ルームの Durable Object にゲームを問い合わせます（1.5 秒で打ち切り）。
- 分かればゲームの title、説明「ブラウザで遊べる{ゲーム名}。リンクからルームに参加・観戦できます。」、そのゲームの画像を出します。分からなければ共通のカード（「ブラウザですぐ遊べるオンラインボードゲーム。友達と対戦・観戦を楽しめます。」）です。
- `og:url` は `invite` を含む共有 URL です。HTML は `no-store` で、生成元の ETag などを外します。
- 共有ダイアログと X での募集の文は [community.md](community.md) と [play.md](play.md) にあります。
- **根拠**: `apps/worker/src/roomShareHtml.ts:8`、`apps/worker/src/roomShareHtml.ts:47`、`packages/protocol/src/roomSharing.ts:31`、`apps/worker/src/htmlAssets.ts:16`、`docs/specs/room-sharing.md:76`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### 対局結果 `/matches/:matchId`

- D1 から公開済みの棋譜のゲームだけを読み（1.5 秒で打ち切り）、title「{ゲーム名}の対局結果 | TetraBoard」、説明「{ゲーム名}の最終盤面と対局結果。棋譜を再生して振り返れます。」、そのゲームの固定の画像を出します。
- 読めなければ共通のカードです。対局ごとの画像は作りません。
- **根拠**: `apps/worker/src/matchSharing/html.ts:7`、`apps/worker/src/matchSharing/readMatch.ts:5`、`packages/protocol/src/matchSharing.ts:148`、`docs/specs/result-sharing.md:15`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### 掲示板と大会

- 投稿の詳細は、投稿のゲームの画像と、投稿から作った title と description を使います。
- 大会の詳細は大会のゲームの画像、大会一覧は共通の画像です。
- **根拠**: `apps/worker/src/boardPages.ts:86`、`apps/worker/src/tournamentPages.ts:139`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### 今日のパズル `/daily/:number` と `/daily/:number/og.png`

- `/daily/:number` の HTML は、今日以前の存在する回のときだけ作ります。
  - `og:image` と `twitter:image` を `/daily/:number/og.png` に差し替えます。
  - 代替説明は「今日のパズル #回数 の将棋の問題の局面」です。
  - 説明は「将棋の3手詰め、四人将棋の1手詰め、リバーシの終盤の最善手、五目並べの四を続けて勝つ手筋の4問。登録なしでブラウザから解けます。」です。
- `/daily` は将棋の固定の画像です。
- 画像は Worker が最初の要求のときに作ります。
  - 素材: `apps/web/public/assets/ogp/daily/` の 4 枚（土台、数字、小さい数字、駒）。
  - 中身: その回の将棋の問題の初期局面、持ち駒、回数。
  - 作り方: PNG を自前で復号、合成、符号化します。
  - キャッシュ: Cloudflare の Cache API にキー `?v=3` で保存し、`Cache-Control: public, max-age=86400` です。
- 失敗したときの応答:
  - 存在しない回、今日より後の回、数字でない値: 404。
  - 合成に失敗: 将棋の固定の画像へ 302。
- 素材は `apps/worker/scripts/dailyPuzzleOgpAssets.ts` で作り直せます。手元の Chrome とヒラギノ角ゴを使います。
- 配信が無効（本番は今 `false`）のときは HTML も画像も作らず、共通の SPA か 404 を返します。
- **根拠**: `apps/worker/src/dailyPuzzleOgp/html.ts:10`、`apps/worker/src/dailyPuzzleOgp/serve.ts:5`、`apps/worker/src/dailyPuzzleOgp/serve.ts:22`、`apps/worker/src/dailyPuzzleOgp/layout.ts:1`、`apps/worker/src/publicAssets.ts:151`、`apps/worker/scripts/dailyPuzzleOgpAssets.ts:1`、`docs/specs/daily-puzzle.md:47`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 画像の見た目を変えたら `version` を上げてキャッシュを外します。X などの第三者のキャッシュの更新は保証しません。

## 法務ページ

### 公開する文書と表示

- 公開する文書は `/terms`（利用規約）と `/privacy`（プライバシーポリシー）の 2 つです。本文は `packages/protocol` の定数 `legalDocuments` が正本で、Worker の初期 HTML と Web の画面の両方がここを読みます。
- 各文書には次のものを出します。
  - 題名。
  - 署名の行: 「TetraBoard・運営：（運営者名）　文書版・改定日：日付」。版と改定日が違えば両方を書きます。
  - 節ごとの見出しと本文。
  - 問い合わせ先のメールアドレス。
  - 規約のリンクと「ロビーへ」（`/`）。
- 節の数は次のとおりです。
  - 利用規約（10 節）: 利用条件、公開情報と記録、大会、掲示板、利用状況の計測、禁止行為、投稿・画像の権利、アカウントと退会、サービス変更と責任、規約の改定。
  - プライバシーポリシー（14 節）: 運営者とお問い合わせ、取得する情報と目的、最終ログイン日時、公開される情報、大会の参加と記録、掲示板、対局・投稿・画像、Cookieと端末内の保存、保存期間、利用状況の計測、外部サービスと安全管理、退会と削除、削除の進捗と例外、利用対象と改定。
- 初期 HTML は Worker が `app.html` に全文を入れて返します。`no-store`、`noindex, follow` です。ログインやプロフィール設定がなくても読めます。
- 規約へのリンクを置く場所:
  - ロビーのフッター、アカウント系の画面、2 つの文書のページ。
  - 公開ロビー、掲示板、大会、404 の初期 HTML。
  - 登録、初回設定、参加の同意文のそば。
- **根拠**: `packages/protocol/src/legalPages.ts:2`、`packages/protocol/src/privacy.ts:22`、`packages/protocol/src/privacy.ts:135`、`apps/worker/src/routes/legalHtml.ts:19`、`apps/worker/src/routes/legalHtml.ts:41`、`apps/web/src/features/privacy/LegalPage.tsx:5`、`docs/specs/privacy.md:22`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: Tetra で共通のアカウントにするなら、規約と同意の版をサービスごとに持つか共通にするかを決める必要があります（未決）。

### 版

- 今の版は次のとおりです。
  - プライバシーポリシー: 2026-12-09 版。本番の 2026-12-02 版に X でのログインの説明だけを足したもの。
  - 利用規約: 2026-11-26 版。
- 同意の版 `legalVersion` は `2026-11-26` です。再同意が必要な改定のときだけ上げます。ポリシーを 2026-12-09 に上げても、2026-11-26 版への同意をそのまま使います。
- 文書の版（`version`）と同意の版（`legalVersion`）は別の値です。
- **根拠**: `packages/protocol/src/privacy.ts:20`、`packages/protocol/src/privacy.ts:25`、`packages/protocol/src/privacy.ts:88`、`packages/protocol/src/legalConsent.ts:1`、`docs/specs/privacy.md:31`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: Premium 以外の変更で文書を変えるときも、版を上げます（ADR 0025）。

### 同意の記録

- 次の操作の前に、同意の文を出します。
  - 文: 「続けることで、利用規約に同意し、13歳以上であること、18歳未満の場合は保護者の同意を得ていることを確認します。」
  - 対象の操作: 登録、初回のプロフィール設定、ゲストでの参加、結果画面の連携、掲示板の初回の案内など。
  - その操作で、今の `legalVersion` への同意を送ります。
- チェックボックスは置きません。端末にも保存しません。
- 公開範囲の文「対局の棋譜・結果は公開されます。ゲストの名前も棋譜に残ります。登録者は公開プロフィールが表示されます。」も定数で持ちます。
- サーバーの保存先は 2 つです。
  - `legal_consents`: 1 アカウント 1 行。列はアカウント ID、版、同意した時刻（ms）。書き込みは 2 通りあります。同じ版なら時刻を変えない書き方（`consentStatement`）と、毎回上書きする書き方（`saveConsent`）です。退会のときに消します。
  - `oauth_legal_consents`: OAuth のログインに出る前の同意を、`state` に結び付けて 10 分だけ持ちます。期限切れは定期処理で消します。
- `GET /api/account/legal` は今の版に同意済みかを返します。`POST /api/account/legal` は今の版と `accepted: true` のときだけ保存します。Origin が違えば 403、未ログインは 401 です。
- 受け付けるのは今の版との完全一致だけです。古い版を送ると断ります。
- 詳しい流れは [account-auth.md](account-auth.md) にあります。
- **根拠**: `packages/protocol/src/legalConsent.ts:2`、`packages/contexts/privacy/src/domain/consent.ts:1`、`packages/contexts/privacy/src/use-cases/legalConsent.ts:20`、`apps/worker/src/adapters/privacy/consent.ts:7`、`apps/worker/src/routes/legalRoutes.ts:16`、`apps/worker/migrations/0058_baseline.sql:339`、`apps/worker/migrations/0058_baseline.sql:458`、`apps/worker/src/scheduledMaintenance.ts:117`、`apps/worker/src/flows/accountPurge/deletionCleanup.ts:59`、`docs/specs/privacy.md:29`
- **区分**: Tetra 共通候補（認証、運営）
- **引き継ぎの注意**: 同意の行は退会のときに消えます。版を上げると全員に再同意を求めることになります。

### Premium の凍結版（ADR 0025）

- Premium の本番公開は凍結中です。本番と開発の両方に、同じ凍結版の文書を出します。
- 特定商取引法に基づく表記 `/commerce-disclosure` は出しません。Worker は 404 で、どこからもリンクしません。
- `/supporter` と `/account/supporter` も 404 です。Web のルーター、タブの題名、Worker の配信が、同じ定数 `supporterPagesPublished = false` を読みます。
- 決済の API と migration は残し、受付は Secret で閉じています。
- 申込みのときに見せる「提示版」の文書の一覧は、凍結前の 3 文書（2026-12-11 版）に固定しています。凍結中は提示版を出しません。
- 凍結前の 3 文書と画面はコミット `b2dd2d08` にあります。この変更を revert すると戻ります。
- **根拠**: `docs/adr/0025-premium-freeze.md:11`、`packages/protocol/src/legalPages.ts:1`、`packages/protocol/src/supporter.ts:105`、`apps/worker/src/publicAssets.ts:51`、`apps/web/src/app/router.tsx:230`、`apps/worker/src/adapters/payments/supporterOfferVersions.ts:19`
- **区分**: Tetra 共通候補（課金）
- **引き継ぎの注意**: Stripe の Checkout に渡す同意の文には、今も `/commerce-disclosure` へのリンクがあります。再開のときに表記のページを戻し忘れると、リンク切れになります（`apps/worker/src/adapters/payments/checkoutParameters.ts:45`）。決済の中身は [premium-puzzle-settings.md](premium-puzzle-settings.md) にあります。

## ブランド

### サービス名と文言

- サービス名は `TetraBoard` です。どの title も `og:site_name` も、この表記です。
- ドメインは `tetraboard.net`、公式 X は `@tetraboard` です。
- 文言の一覧:

  | 場所 | 文言 |
  | --- | --- |
  | ホームの紹介文 | 将棋・リバーシ・五目並べを、二人でも四人でも。気軽に対戦や観戦を楽しめるオンラインボードゲームサイトです。 |
  | ホームの description | 四人将棋・四人リバーシ・四人五目並べなど6つのボードゲームをブラウザで無料対戦。登録不要でCPUや友達とすぐ遊べます。公開ルームの観戦や毎週の大会も楽しめます。 |
  | OGP の画像 | ブラウザですぐ遊べる |
  | ルームの共通カード | ブラウザですぐ遊べるオンラインボードゲーム。友達と対戦・観戦を楽しめます。 |
  | X での募集 | `{ゲーム名}の対戦相手を募集中！`、`ブラウザですぐ遊べます。気軽に参加してください！`、URL、`#{ゲーム名} #TetraBoard` |
  | 結果の投稿 | 順位や勝敗の文、`棋譜はこちら👇`、URL、`#{ゲーム名} #TetraBoard` |
  | フッター | `© 2026 （運営者名） · TetraBoard` |

- リバーシと四人リバーシは、結果の投稿で「（オセロ）」を添えます。
- 運営者名は規約の署名とフッターに出ます。値は `packages/protocol/src/privacy.ts:138` と `apps/web/src/features/lobby/LobbyFooter.tsx:15` にあります。
- **根拠**: `apps/web/src/features/lobby/GeneralLobbyPage.tsx:100`、`apps/web/src/seo/lobbyMetadata.ts:106`、`packages/protocol/src/roomSharing.ts:9`、`packages/protocol/src/roomSharing.ts:34`、`packages/protocol/src/matchSharing.ts:121`、`packages/protocol/src/games.ts:69`、`apps/web/src/features/lobby/LobbyFooter.tsx:15`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: ホームの description の「6つのボードゲーム」は数の直書きです。ゲームを足したら直します。

### ロゴ

- ロゴはマークとワードマークの 2 つで、`apps/web/public/assets/brand/` に SVG で置きます。
  - マーク: 緑の盤を十字で 4 つに分け、黒・白・赤・青の石を置いた正方形。`<img>` で出し、読み上げません（`alt=""`）。色はどこでも固定です。
  - ワードマーク: Inter の字形をパスにした「Tetra」と「Board」の 2 枚の SVG。CSS の `mask-image` で、Tetra を文字の色、Board をブランドの色で塗ります。読み上げ名は「TetraBoard」です。
- 出す場所とワードマークの色:
  - 共通ヘッダー: 標準色（`#19251f` と `#278455`）。ゲームのテーマの画面でも変えません。
  - 総合ロビーの見出し: 標準色。白い角丸の枠にマークを入れます。
  - 初期 HTML のヘッダー: 標準色。React に替わってもロゴが動かない大きさと位置です。
  - マイページのサポーターへのリンク、`/supporter`: テーマ色（凍結中は出ません）。
- 大きさ: ヘッダーのマークは 28px（1023px 以下は 26px）、ワードマークは高さ 20px（1023px 以下は 15.2px）です。
- ダークモードはなく、OS の設定でロゴは変わりません。
- **根拠**: `docs/specs/logo.md:16`、`docs/adr/0023-svg-logo.md:1`、`apps/web/src/shared/ui/BrandMark.tsx:1`、`apps/web/src/shared/ui/BrandWordmark.tsx:1`、`apps/web/src/shared/theme.css:182`、`apps/web/src/shared/ui/HeaderBrand.tsx:8`、`apps/web/src/seo/InitialNavigation.tsx:25`
- **区分**: Tetra 共通候補（UI。ロゴの出し方の仕組み）
- **引き継ぎの注意**: ワードマークは CSS の mask に頼るので、強制カラーと印刷では `forced-color-adjust: none` と `print-color-adjust: exact` で色を保っています。

### favicon、ホーム画面のアイコン、manifest

- `index.html` の `head` に入れているもの:
  - `favicon.ico`（16、32、48 px の 3 枚入り）。
  - SVG の favicon `/assets/brand/tetraboard-favicon.svg`（マークの周りの透明な余白を詰めたもの）。
  - iOS 用の `apple-touch-icon.png`（180×180。白い背景にマーク）。
  - `og:site_name`。
- Web App Manifest と `theme-color` はありません。
- favicon、`apple-touch-icon.png`、`robots.txt`、`sitemap.xml` は Worker が名前を決め打ちで静的アセットとして返します。
- 本番のビルドだけ、Cloudflare Web Analytics のビーコンを `head` に入れます（[admin-analytics.md](admin-analytics.md)）。
- **根拠**: `apps/web/index.html:5`、`apps/web/public/favicon.ico`、`apps/web/public/apple-touch-icon.png`、`docs/specs/logo.md:35`、`apps/worker/src/publicAssets.ts:231`、`apps/web/build/webAnalytics.ts:6`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

## 食い違い・未決・見直し候補

### docs と実装の食い違い

- ルーム共有の仕様は、sitemap の対象を「総合ロビー、6ゲームロビー、四人将棋のルール、大会一覧、公開済みの大会詳細」としていて、`/how-to-play` が抜けています。実装は利用ガイドも載せています。（`docs/specs/room-sharing.md:84`、`apps/web/build/renderPublicLobby.tsx:264`）
- 今日のパズルの仕様は、`/daily/回数` の初期 HTML の title を回数と日付入りとしています。しかし画面の中で `/daily/回数` へ移ったときは、Web が title を「今日のパズル | TetraBoard」、robots を `noindex,follow` にし、OGP も外します。仕様は画面内での遷移に触れていません。（`docs/specs/daily-puzzle.md:51`、`apps/web/src/seo/pageMetadata.ts:171`、`apps/web/src/seo/pageMetadata.ts:220`）

### 未決

- 固定の OGP 画像 7 枚を作り直す手順と素材が、リポジトリにありません。（`docs/development.md:1012`）
- Tetra で共通のアカウントにしたとき、利用規約と同意の版をサービスごとに持つか共通にするかは決まっていません。（`packages/protocol/src/legalConsent.ts:2`）
- `/daily` は本番で検索の対象にする仕様ですが、sitemap に載せるかどうかは資料にありません。（`docs/specs/daily-puzzle.md:53`、`apps/web/build/renderPublicLobby.tsx:252`）

### 見直し候補

- 検索の対象かどうかを、ビルド時の `VITE_SEARCH_INDEXABLE` と、実行時の `APP_ORIGIN === "https://tetraboard.net"` の 2 つで決めています。（`apps/web/src/seo/lobbyMetadata.ts:4`、`apps/worker/src/tournamentPages.ts:193`）
- 開発の Worker は全応答に `noindex, nofollow` を付けます。一方、HTML の meta は `noindex,follow` で、値が揃っていません。（`apps/worker/src/worker.ts:176`、`apps/web/build/generatePublicLobbies.ts:56`）
- title の区切り（`|`、`｜`）がページごとに揃っていません。（`packages/protocol/src/tournamentPages.ts:12`、`apps/web/src/seo/lobbyMetadata.ts:17`）
- HTML の書き換えが 3 系統あり、同じ meta の差し込みを別々に実装しています。ビルド時の文字列置換、Worker の `HTMLRewriter`、画面内の DOM 操作です。（`apps/web/build/renderPublicLobby.tsx:62`、`apps/worker/src/roomShareHtml.ts:73`、`apps/web/src/seo/pageMetadata.ts:182`）
- 法務ページの HTML のエスケープ関数がファイルごとに別です（`legalHtml.ts` は `'` を置き換えません）。（`apps/worker/src/routes/legalHtml.ts:8`、`apps/worker/src/htmlAssets.ts:1`）
- Checkout の同意文が、404 の `/commerce-disclosure` を参照したまま残っています。（`apps/worker/src/adapters/payments/checkoutParameters.ts:45`）
