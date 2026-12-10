# TetraBoard の仕様の棚卸し

TetraBoard を Tetra（共通の認証 Tetra ID、共通の UI パッケージ、SvelteKit のフロントを持つモノレポ）へ作り直す前に、今の TetraBoard が実際にどう動くかを書き出したものです。新しい設計は書きません。

## 前提

- 対象: リポジトリ `yksw-clm/tetraboard-2026` の `develop`、コミット `691195d8`（2026-12-10）。本番は https://tetraboard.net です。
- 書き出した材料: コード（`apps/`、`packages/`）、`docs/`（README、仕様書、ルール、ADR、構成文書、開発文書、手順書）、`apps/worker/wrangler.jsonc`、D1 の migration です。本番の D1 は、表の有無と件数だけを読み取りで確かめました（2026-12-10）。
- docs と実装が食い違うときは、実装を正として書き、違いを各ファイルの最後の節に残しています。
- 根拠は `path:行` で書いています。パスはリポジトリのルートから数え、行番号は上のコミットのものです。新しいモノレポへ移しても辿れるよう、リポジトリ内へのリンクは使っていません。
- 各節の最後に、次の 3 つを付けています。
  - **根拠**: 主なファイルと行
  - **区分**: 「Tetra 共通候補」（認証、UI、計測、通知、課金、運営など、Tetra の他のサービスと共有できそうなもの）か「TetraBoard 固有」か
  - **引き継ぎの注意**: 守るべき決まり、既知の問題、使われていない機能
- 個人情報と秘密の値は書いていません。秘密は名前だけです。
- この棚卸しは、上のコミットの時点の記録です。仕様の正本は、引き続き `README.md`、`docs/specs/`、`docs/rules/` です。

## 目次

| ファイル | 内容 |
| --- | --- |
| [screens.md](screens.md) | 画面と URL の一覧（何ができるか、ログインの要否、PC とスマホの違い）、共通のヘッダー・ナビ・フッター、読み込み・エラー・404 の表示、共通 UI とスタイル |
| [games.md](games.md) | ゲーム 6 種（将棋、四人将棋、リバーシ、四人リバーシ、五目並べ、四人五目並べ）のルールと実装の決まり（時計、投了、切断、千日手、引分、棋譜の形式） |
| [cpu-ai-tools.md](cpu-ai-tools.md) | 練習対局（ブラウザ内の CPU）、サーバーの CPU 席、外部 AI のコンテナ、レート戦の CPU 補充、CPU 枠、対局参加 BOT、ローカル AI 解析 widget |
| [account-auth.md](account-auth.md) | ゲスト、OAuth（Google、Discord、X）、ログイン方法の追加と統合、終局後の登録と対局の引き継ぎ、セッション、管理者、退会、プロフィール、同意 |
| [play.md](play.md) | ルーム、観戦、チャットとスタンプ、再戦、共有、ロビー、レート戦とマッチング、レートの計算、対局履歴、公開棋譜、リプレイ、戦績、ランキング、バッジ |
| [community.md](community.md) | 大会、ルームと大会のチャット、掲示板、通報とモデレーション、フィードバック、お知らせ |
| [premium-puzzle-settings.md](premium-puzzle-settings.md) | 通知、表示・サウンド設定、Premium（サポーター、Stripe、凍結の仕組み）、今日のパズル |
| [admin-analytics.md](admin-analytics.md) | 管理画面、管理者の認証、KPI の定義と計算、計測（Analytics Engine のイベントと項目、Web Analytics） |
| [api.md](api.md) | HTTP API の一覧（メソッド、パス、認証、用途）と、HTML・画像・転送のパス、共通の決まり |
| [realtime.md](realtime.md) | Durable Object（GameRoom、MatchmakingCoordinator、TournamentCoordinator、CpuCapacity）、WebSocket のメッセージ、切断と復帰、DO と D1 の整合 |
| [data.md](data.md) | D1 の表と列の意味、保存期間、個人情報の列と退会での消し方、R2、Cache API、Cookie、ブラウザの保存領域 |
| [operations.md](operations.md) | wrangler の設定と環境、定期処理（cron）、外部サービス、環境変数と秘密の名前、ビルドとデプロイ、ローカル開発 |
| [seo-brand-legal.md](seo-brand-legal.md) | SEO（title、構造化データ、sitemap、noindex）、OGP、法務ページ（利用規約、プライバシー、特商法）、ブランドの文言とロゴ |
| [findings.md](findings.md) | docs と実装の食い違い、未決の点、作り直しで見直したほうがよい点の一覧 |

## 読み方

- 作り直しの範囲を決めるときは、先に [findings.md](findings.md) を読み、各ファイルの「区分」で Tetra 共通に移すものを拾います。
- 失ってはいけないデータ（アカウント、レート、戦績、棋譜）に関わる決まりは、[data.md](data.md)、[account-auth.md](account-auth.md)、[realtime.md](realtime.md) の「引き継ぎの注意」にあります。
- 書けなかったこと、確かめられなかったことは、各ファイルに「未確認」と書いています。
