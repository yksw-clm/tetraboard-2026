# 通知・設定・Premium・今日のパズル

アプリ内通知（ベル）とブラウザ通知、表示・サウンド設定、Premium（サポーター、Stripe 決済。本番は凍結中）、今日のパズルが、develop の 691195d8 時点で実際にどう動くかをまとめます。お知らせ記事の管理は [community.md](community.md)、バッジの判定は [games.md](games.md)、ルームの効果音の再生箇所は [play.md](play.md)、計測は [admin-analytics.md](admin-analytics.md)、退会の流れは [account-auth.md](account-auth.md) を参照してください。

## 通知

### 通知の種類と作られる時機

通知は D1 の `notification_events` に 1 行 1 件で入ります。種類は 4 つだけです（CHECK 制約）。プッシュ通知（Service Worker、Push API）とメール通知はありません。

| 種類 | 宛先 | 作る時機 | 一覧のラベルとタイトル |
| --- | --- | --- | --- |
| `announcement` | 全員（`account_id=''`） | お知らせ記事を初めて公開にした保存。編集・再公開では作らない | 「運営からのお知らせ」、記事タイトル |
| `tournament` | 表彰対象の本人（登録者とゲストアカウント） | 大会の確定と同じ batch。対局数 1 以上で 1 位か 2 位の人だけ | 「大会結果」、「{大会名}で{同率}優勝／準優勝しました！」 |
| `badge` | 本人 | 対局保存と同じ batch。バッジのトースト台帳に新しく入った行から作る。1 対局 1 件にまとめる | 「バッジ」、トーストと同じ見出し |
| `reply` | 掲示板の親投稿の投稿者 | 返信の投稿と同じ batch。自分への返信では作らない。1 返信 1 件 | 「返信」、「{名前}さんから返信: {本文の先頭 30 字}」 |

- 同じ `(kind, source_id, account_id)` は 1 件だけです（一意制約）。
- `badge` は `notification_metadata.started_at_ms` より後の台帳だけが対象です。導入前の分は作りません。
- `reply` の名前と本文は作成時に保存せず、一覧を取得した時点の投稿と名前を結合して出します。返信・親投稿のどちらかが非公開になるか、投稿者が退会受付済みなら、一覧・詳細・未読判定から外れます。
- 詳細には全文、表彰内容、バッジ画像と星の変化を出し、「元の記事へ」（`/updates/:id`）、「大会結果へ」（`/tournaments/:id`）、「マイページでバッジを見る」（`/account`）、「投稿を見る」（掲示板の投稿ページ）へリンクします。
- **根拠**: `apps/worker/src/db/schema/notifications.ts:72`、`apps/worker/src/adapters/community/announcements.ts:45`、`apps/worker/src/adapters/tournament/finalization.ts:28`、`packages/contexts/tournament/src/use-cases/finalize.ts:16`、`apps/worker/src/adapters/community/badgeEvents.ts:3`、`apps/worker/src/adapters/community/boardPosting.ts:69`、`apps/worker/src/adapters/community/notifications.ts:14`、`apps/web/src/features/notifications/notificationResponses.ts:26`、`README.md:645`、`docs/specs/board.md:148`
- **区分**: Tetra 共通候補（通知）
- **引き継ぎの注意**: 通知の作成は元の書き込みと同じ D1 batch で行い、元の処理が失敗したら通知も残りません。`kind` を増やすと CHECK 制約の作り直しが要ります（`apps/worker/migrations/0061_board_reply_notifications.sql`）。

### 一覧・既読・未読の判定

- API は `GET /api/notifications`（一覧、20 件ずつ、`cursor` で古い方へ、`after` で下限、`announcementId` で記事を指定）、`GET /api/notifications/:id`、`GET /api/account/notifications/unread`、`POST /api/account/notifications/read`（`{id}`）、`POST /api/account/notifications/read-all`（`{through}`）です。`/account/notifications/*` はログイン必須で、POST は `Origin` が `APP_ORIGIN` と一致しないと 403 です。応答はすべて `no-store` です。
- `replies=1` を付けたときだけ返信通知を含めます。Web は GET に必ず付けます。
- 既読は 3 段で判定します。`legacy=1`（導入前に移した行）、`read_all_seq` 以下、全体通知は初回利用時の `baseline_seq` 以下、`account_notification_reads` に個別の行がある、のどれかなら既読です。
- アカウントの初回アクセスで `account_notification_state` を作り、その時点の全体通知の最大番号を `baseline_seq` にします。本人宛の通知は既読にしません。
- 「すべて既読にする」は、操作時に取得済みの番号上限（`upperBound`）を送ります。採番済みの最大値（`sqlite_sequence`）を超える番号は 400 で拒みます。
- アカウントのない閲覧者は全体通知だけを見ます。既読は localStorage の `tetraboard:notification-reads`（`{through, ids}`）に置きます。保存できなければメモリで反映し、「既読はこの画面で反映されていますが、再読み込み後は保持されない場合があります。」を出します。
- 一覧を開くだけでは既読にせず、詳細の表示時に記録します。`/updates/:id` を直接開いたときも同じ記事を既読にします。
- **根拠**: `apps/worker/src/routes/notificationRoutes.ts:24`、`apps/worker/src/adapters/community/notifications.ts:19`、`apps/worker/src/adapters/community/notifications.ts:28`、`apps/worker/src/adapters/community/notifications.ts:31`、`packages/contexts/community/src/use-cases/notifications.ts:74`、`packages/contexts/community/src/domain/notifications.ts:1`、`apps/web/src/features/notifications/notificationRequest.ts:23`、`apps/web/src/features/notifications/anonymousReads.ts:2`、`apps/web/src/features/notifications/NotificationProvider.tsx:275`
- **区分**: Tetra 共通候補（通知）
- **引き継ぎの注意**: 番号は `AUTOINCREMENT` の採番に依存します。表を作り直す移行では採番の上限も引き継ぐ必要があります（`docs/development.md:70`）。

### ベルの表示と更新

- 共通ヘッダーの設定ボタンのすぐ左にベルを置きます。未読があれば赤い点だけを出し、件数は出しません。読み上げ名は「お知らせ」「お知らせ（未読あり）」です。対局画面にはベルを置きません。
- ヘッダー表示中は、本人確認後に未読確認と最新 20 件の先読みを並行し、30 秒ごと・表示復帰・オンライン復帰で未読を確認します。未ログインは一覧をたどって端末の既読と比べます。
- 通知の通信は 10 秒で中止します。本人やセッションが変わると取得中の要求を捨て、メモリの一覧も破棄します。
- 一覧の操作は更新（アイコンだけ）、「すべて既読にする」、「もっと見る」です。分類タブ・削除・手動送信はありません。
- **根拠**: `apps/web/src/features/notifications/NotificationBell.tsx:7`、`apps/web/src/features/notifications/NotificationProvider.tsx:25`、`apps/web/src/features/notifications/NotificationProvider.tsx:153`、`apps/web/src/features/notifications/notificationRequest.ts:21`、`apps/web/src/features/notifications/NotificationDialog.tsx:209`、`README.md:649`
- **区分**: Tetra 共通候補（通知、UI）
- **引き継ぎの注意**: 詳細を開いた通知が消えていた場合の文言が 2 つあります（`NotificationDialog.tsx:63` の「このお知らせは現在表示できません。一覧を更新してください。」と `NotificationDialog.tsx:278` の「このお知らせは表示できなくなりました。」）。

### 保存期間・統合・退会

- 通知と既読は期限なしで保持します。定期処理で消すことはありません。
- ゲストを既存アカウントへ統合するときは、統合前の既読を行に実体化してから宛先を移します。同じ元イベントの通知は 1 件にまとめ、どちらかで既読なら既読です。統合先の `baseline_seq` と `read_all_seq` は 0 に戻します。
- 退会のデータ削除で、本人宛の通知、既読、状態を消します。
- **根拠**: `apps/worker/src/adapters/community/notifications.ts:193`、`apps/worker/src/flows/guestRegistration/guestLink.ts:142`、`apps/worker/src/flows/accountPurge/deletionCleanup.ts:51`、`README.md:659`
- **区分**: Tetra 共通候補（通知）
- **引き継ぎの注意**: 通知はアカウント単位なので、Tetra ID で複数サービスを束ねる場合は、通知の発行元サービスと宛先の対応を決める必要があります。

### バッジのトースト

- ベルとは別に、四人リバーシ・四人将棋のバッジ獲得・昇格を画像付きトーストで出します。台帳は `account_badge_notifications` で、トーストの表示済みとベルの既読は別に管理します。
- `POST /api/account/badge-notifications/claim`（`{token}`）で最古の未表示 1 件を 15 秒貸し出し、`shown`・`renew`・`release` で表示済み・延長・返却します。別端末が借りている間は次の対局分も待ちます。通信断による再表示は許容しています。
- **根拠**: `apps/worker/src/routes/badgeNotificationRoutes.ts:29`、`packages/contexts/record/src/use-cases/badgeNotifications.ts:22`、`apps/worker/src/adapters/record/badgeNotifications.ts:6`、`apps/web/src/features/badges/badgeNotificationApi.ts`、`README.md:513`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 表示済みにならない行は消しません（退会時だけ削除）。

### ブラウザ通知（ルームへの参加）

- 唯一のブラウザ通知です。待機中のルームで、対局者がタブを隠している間にほかの人が参加すると、タブ名を「(n) 参加者が来ました」に変えます。
- ルーム情報の「参加を通知する」で `Notification.requestPermission()` を呼びます。許可済みなら「○○さんが参加しました」のブラウザ通知も出し、押すとタブを前に出します。ボタンの文言は「参加を通知する」「参加を通知中」「通知はブラウザで許可されていません」「このブラウザでは通知を使えません」です。
- 許可はブラウザが管理し、サーバーには保存しません。
- **根拠**: `apps/web/src/features/room/useRoomJoinNotice.ts:13`、`apps/web/src/features/room/RoomInfo.tsx:26`、`docs/specs/room.md:271`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: iPhone の Safari で通知が出るかは未確認です（`docs/specs/room.md:278`）。

## 表示・サウンド設定

### 共通の 3 項目

- 項目は「効果音」「カード上のスタンプ表示」「着手アニメーション」で、初期値はすべて ON です。
- 入口は共通ヘッダーの歯車「表示・サウンド設定」、ルーム情報の見出し行の歯車、保存棋譜の設定です。スタンプパネルにもスタンプ表示のスイッチがあります。切り替えた時点で反映・保存し、保存ボタンはありません。
- 保存先は localStorage の `tetraboard:settings:v1`（`{soundEnabled, stampsVisible, boardAnimationsEnabled}`）です。端末保存だけで、アカウントには保存しません。ゲストとログインで共通、ログイン・ログアウトでも変わりません。
- 不正な値や欠けた項目は項目ごとに ON にします。`storage` イベント、`pageshow`、タブ再表示で別タブの変更を取り込みます。
- 保存に失敗しても今のタブでは反映し、「この画面では反映されていますが、次回の読み込み後は保持されない場合があります。」を出します。
- 音量、音ごとの設定、サーバー保存はありません。
- **根拠**: `apps/web/src/shared/browserSettings.ts:1`、`apps/web/src/shared/browserSettings.ts:71`、`apps/web/src/shared/browserSettings.ts:104`、`apps/web/src/shared/ui/BrowserSettings.tsx`、`docs/specs/room.md:161`、`docs/development.md:343`
- **区分**: Tetra 共通候補（UI）
- **引き継ぎの注意**: OFF 中に起きた音・スタンプ・着手演出は、ON に戻しても再演しません。

### 効果音と時間切れ 5 秒前の時計音

- 音源は `join`、`bot`、`put`、`start`、`end`、`clock` の 6 つの mp3 で、Web Audio で鳴らします。対応環境では `navigator.audioSession.type = "ambient"` にします。
- 最初のクリック・`pointerup`・キー操作で音声を有効にします。操作前・非表示中の音は後から鳴らしません。タブが隠れたら止めます。
- 時計音は本人の手番だけで、サーバーの期限 `turnExpiresAt` までの残りが 5,000ms 以下に入った最初の判定で 1 回鳴らします。秒読みがあれば秒読みの残り 5 秒が対象です。期限を越えて鳴らさず、着手・投了の送信成功、手番交代、切断、非表示で止めます。
- 時計の赤い強調は効果音の設定と独立していて、観戦者にも出します。
- 再生タイミングの一覧は `docs/specs/room.md:252` にあります（[play.md](play.md) と重なります）。
- **根拠**: `apps/web/src/shared/soundEffects.ts:5`、`apps/web/src/shared/soundEffects.ts:28`、`apps/web/src/shared/soundPlayer.ts:34`、`docs/specs/room.md:252`、`docs/specs/room.md:280`
- **区分**: Tetra 共通候補（UI）
- **引き継ぎの注意**: フィッシャー方式は未導入です。導入時の時計音の条件は `docs/specs/room.md:293` に方針だけがあります。

### 盤の外観（サポーター限定）

- 会員資格が有効な本人だけに、「将棋の盤と駒」（標準・二文字・ダーク）、「リバーシの盤と石」（標準・ウォールナット・スレート）、「五目並べの盤と石」（標準・青磁・夜藍）の選択欄を出します。非会員・ゲストには選択欄も見本も出しません。
- 選択は localStorage の `tetraboard:appearance:v1:{profileId}` に系統ごとに保存します。端末とアカウントの組で保存し、端末間では同期しません。資格を失っても選択を残し、再加入で戻します。
- 盤や選択欄を表示している間は資格を約 60 秒ごとに確かめ、照会が 10 秒を超えるか資格がなくなれば標準の盤に戻します。
- 選択欄の並び（ADR 0020）は開発者の確認待ちです。
- **根拠**: `apps/web/src/shared/boardAppearanceSettings.ts:4`、`apps/web/src/features/supporter/useActiveSupporterMembership.ts:13`、`docs/specs/room.md:184`、`docs/specs/room.md:198`、`docs/development.md:355`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: Premium が凍結中なので、本番で選択欄を見る人はいません（下の「Premium」）。

## Premium（サポーター）

### 凍結の仕組みと本番の状態

- 2026-12-09 から公開を凍結しています（ADR 0025）。`packages/protocol` の定数 `supporterPagesPublished` が `false` で、Web のルーターと Worker の配信が `/supporter` と `/account/supporter` を 404 にします。開発環境も同じです。
- `/commerce-disclosure`（特定商取引法に基づく表記）も 404 で、フッターと初回 HTML のリンクもありません。公開文書はプライバシーポリシー 2026-12-09 版と利用規約 2026-11-26 版だけです。法務の表示は [seo-brand-legal.md](seo-brand-legal.md) を参照してください。
- 申込の受付は Worker の Secret `SUPPORTER_CHECKOUT_ENABLED` が `"true"` のときだけ開きます。本番の `vars` にはこの名前を置かず、凍結中は Secret も登録しない運用です。開発の `vars` は `"false"` です。
- 決済の API、Webhook、照合、退会時の課金停止、migration は残しています。API（`/api/account/supporter/*` など）は凍結中も応答します。
- 本番に Stripe の接続 Secret（`STRIPE_SECRET_KEY` など）が登録されているかはリポジトリから確かめられません（未確認）。
- **根拠**: `packages/protocol/src/supporter.ts:105`、`apps/web/src/app/router.tsx:231`、`apps/worker/src/publicAssets.ts:52`、`packages/protocol/src/legalPages.ts:1`、`apps/worker/wrangler.jsonc:9`、`apps/worker/wrangler.jsonc:77`、`apps/worker/wrangler.jsonc:169`、`docs/adr/0025-premium-freeze.md:13`、`docs/runbooks/deploy.md:204`、`docs/runbooks/deploy.md:221`
- **区分**: Tetra 共通候補（課金）
- **引き継ぎの注意**: 凍結解除は凍結 PR の revert（凍結前は `b2dd2d08`）と、文書・提示版の日付の作り直しが前提です（`docs/runbooks/deploy.md:231`）。

### 販売条件

- 正式名称は「TetraBoard プレミアムサポーター」、称号は「サポーター」です。月額 480 円（支払総額）、JPY、数量 1、毎月自動更新、カードのみです。
- 申し込めるのは、Google・X・Discord のどれかと連携し、プロフィール設定を終え、ゲスト統合の確認待ちでない本人です。1 アカウント同時に 1 契約です。
- 価格は Worker が Stripe の Price を検査します。480 円、JPY、月 1 回、試用期間なし、`tax_behavior` は `inclusive` か `unspecified` でなければ使いません。Price ID は `vars.STRIPE_PRICE_ID`（本番と開発で別）です。
- 通常解約は期間末解約で、日割りの返金はしません。退会では即時に契約を終え、退会受付後に確定した決済は全額返金します。
- 18 歳未満には保護者の同意を求めます。条件の全文は `docs/specs/payments.md:13` にあります。
- **根拠**: `packages/protocol/src/supporter.ts:102`、`apps/worker/src/adapters/payments/supporterAccess.ts:41`、`apps/worker/src/db/oauthCredentialProviders.ts:2`、`apps/worker/src/adapters/payments/checkoutParameters.ts:51`、`docs/specs/payments.md:13`
- **区分**: Tetra 共通候補（課金）
- **引き継ぎの注意**: 販売条件の文言は `packages/protocol/src/supporterSaleTerms.ts` と提示版（`apps/worker/src/adapters/payments/supporterOfferVersions.ts`）にあり、提示版の文書の参照は凍結前の 2026-12-11 版に固定されています。

### 申込（Checkout）

- `GET /api/account/supporter/offer` が本人ごとの `action`（`closed`、`link`、`finish_registration`、`confirm`、`resume`、`pending`、`manage`、`review`）を返し、画面はこれだけで出し分けます。受付が閉じていれば `closed` です。
- 提示版は環境で選びます。本番は `SUPPORTER_CHECKOUT_OFFER_VERSION` が承認済みの `live-…` に一致したときだけで、`SUPPORTER_LIVE_ACCOUNT_ID` があればその本人だけに開きます。開発は `SUPPORTER_SANDBOX_ACCOUNT_ID` の本人だけに開きます。
- `confirm` で発行する確認用トークンは 15 分有効です。`POST /api/account/supporter/checkout` は契約条件の同意（`termsAccepted`）と、必要な版では Stripe への提供同意（`transferConsent`）を受け、Hosted Checkout の URL を返します。
- Checkout Session は `mode: "subscription"`、カードだけ、`locale: "ja"`、プロモーションコードなし、65 分で失効、利用規約への同意必須です。`client_reference_id` と契約の metadata `tb_ref` に不透明な相関子（内部 ID の HMAC、`v1_` 付き）を入れます。メールアドレスは渡しません。戻り先は `/account?supporter=return` と `/account?supporter=cancel` です。
- 戻り先だけでは資格を与えません。Webhook と照合で決めます。
- **根拠**: `apps/worker/src/adapters/payments/supporterOffer.ts:24`、`apps/worker/src/adapters/payments/supporterOfferVersions.ts:184`、`apps/worker/src/adapters/payments/checkoutStore.ts:13`、`apps/worker/src/adapters/payments/checkoutParameters.ts:11`、`apps/worker/src/routes/paymentAccountRoutes.ts:175`、`docs/adr/0016-stripe-payments.md:48`、`docs/specs/payments.md:36`
- **区分**: Tetra 共通候補（課金）
- **引き継ぎの注意**: 相関子の秘密 `PAYMENT_CORRELATION_SECRET` は使い始めたら変えられません。変えると既存契約を本人に結び付けられなくなります。

### Webhook・照合・定期処理

- Webhook は `POST /api/payments/stripe/webhook` です。署名を検証し、本文は 1 MiB まで、モード（live／test）と記録済みの Stripe アカウントが一致しないと 400 か 503 を返します。`PAYMENT_ACCOUNT_SETUP_ID` がある間は 503 です。
- 扱うイベントは 13 種です。`checkout.session.completed`、`checkout.session.expired`、`customer.subscription.created`／`updated`／`deleted`、`invoice.paid`、`invoice.payment_failed`、`invoice.payment_action_required`、`charge.refunded`、`refund.created`／`updated`／`failed`、`invoiceitem.deleted` です。
- イベント ID を `payment_webhook_events` に記録してから 200 を返し、照合は `waitUntil` で後から行います。本文の状態は適用せず、Stripe の API から取り直します。受付記録は 30 日後に消します。
- 毎時の cron（`0 * * * *`）で、未完了の照合、申込の後始末、退会時の停止と返金を再試行します。
- カード変更は Stripe の顧客ポータルの専用構成（`SUPPORTER_PORTAL_CONFIGURATION_ID` ほか）へ案内します。通常解約はサイトの `POST /api/account/supporter/cancel` で受け付け、Stripe の `cancel_at_period_end` を使います。
- 管理 API（`/api/admin/payments/*`）に、Stripe アカウントの記録、全件照合、消失した契約の確認、購入の個別調査、退会の調査があります。
- **根拠**: `apps/worker/src/routes/paymentWebhookRoutes.ts:17`、`packages/contexts/payments/src/domain/webhook.ts:19`、`apps/worker/src/adapters/payments/stripeWebhookReceipt.ts:16`、`apps/worker/src/adapters/payments/withdrawalWebhook.ts:8`、`apps/worker/src/adapters/payments/withdrawalDeletionEvidence.ts:9`、`apps/worker/src/adapters/payments/reconciliation.ts:19`、`apps/worker/src/scheduledMaintenance.ts:83`、`apps/worker/src/routes/paymentAccountRoutes.ts:227`、`apps/worker/src/routes/paymentAccountRoutes.ts:268`、`apps/worker/src/routes/paymentAdminRoutes.ts:82`、`docs/runbooks/deploy.md:378`
- **区分**: Tetra 共通候補（課金）
- **引き継ぎの注意**: Stripe の購読イベントの設定は Dashboard 側で、リポジトリには手順書しかありません。migration で作る `payment_` で始まる表は 24 あり（`apps/worker/migrations/0073_payments.sql` 以降）、退会・返金の証跡を含みます。

### 会員資格の判定

- 資格の期限は、照合済み（`matched`）の契約の支払い済み期限です。`unpaid`、`incomplete`、`incomplete_expired` は資格なしです。
- `active` か `past_due` で解約予約がなく終了していない契約には、支払い済み期限から最大 24 時間の猶予を足します。契約の終了時刻が早ければそこで止めます。複数の契約では最も遅い期限を使います。
- 支払い済み期限は、照合のたびに支払い済み請求書の全履歴から求めます。0 円や相殺、日割りの請求は期間を作りません。
- `GET /api/account/supporter` が `active`、`until`、`cancelAtPeriodEnd`、`firstPaidAt`、連続月数を返します。ゲストは常に資格なしです。
- **根拠**: `packages/contexts/payments/src/domain/membership.ts:21`、`packages/contexts/payments/src/domain/membership.ts:39`、`apps/worker/src/routes/paymentAccountRoutes.ts:62`、`docs/specs/payments.md:63`
- **区分**: Tetra 共通候補（課金）
- **引き継ぎの注意**: Tetra で資格を複数サービスに効かせる場合も、この「照合済みの支払い証跡からだけ資格を作る」規則を崩さないこと。

### 特典

- **Premium 表示**: 共通ヘッダーの「TetraBoard」の下に「Premium」を出します。枠とバッジの公開設定にかかわらず本人には出ます。
- **金色の枠**: 資格がある間、本人のアイコンに金色の枠を付けます。初期値はオンで、「プロフィールを編集」の「Premium枠をつける」で切り替え、アカウント（`supporter_avatar_frames`）に保存します。他人の画面には `POST /api/avatar-frames` で `avatarFrame: "gold"` だけを返します。
- **ヘッダー画像**: JPEG・PNG・WebP（5 MiB 以下）を中央 4:1 で切り抜き、1200×300px・1 MiB 以下の WebP で保存します。資格が切れたら配信を止め、最新 1 枚は削除か退会まで残します。公開取得は `/api/players/:profileId/header/:generation` です。
- **サポーターバッジ**: 金のハートと「連続○ヶ月」です。起点は対象期間の開始と支払い確定の遅い方で、日本時間の翌月同日・同時刻で 1 か月です（該当日がなければ月末）。資格が途切れたら 0 か月から数え直します。
- バッジの公開プロフィールでの表示は初期オフで、同意文（版 `2026-12-06`）を確認してオンにします。許可はその連続期間に限ります。公開取得は `/api/players/:profileId/supporter-badge` で、返すのは月数だけです。
- 退会受付で枠の設定、バッジの公開、ヘッダー画像の公開を止めます。
- **根拠**: `apps/web/src/shared/ui/AppHeader.tsx:60`、`apps/worker/src/routes/paymentAccountRoutes.ts:131`、`apps/worker/src/routes/avatarFrameRoutes.ts:9`、`packages/protocol/src/profileHeader.ts:7`、`packages/contexts/payments/src/domain/supporterBadge.ts:15`、`packages/protocol/src/supporter.ts:68`、`apps/worker/src/routes/playerProfileRoutes.ts:27`、`apps/worker/src/adapters/payments/supporterBadges.ts:181`、`docs/specs/payments.md:76`
- **区分**: Tetra 共通候補（課金、UI）。盤の外観と特典の中身は TetraBoard 固有
- **引き継ぎの注意**: 本番では契約がないため、どの特典も誰にも出ていません。

### マイページの導線

- マイページの `SupporterNavigation` は、`offer.action` が `manage`（または `managementAvailable`）なら `/account/supporter` への「契約管理へ」、`link` などなら `/supporter` へのリンクを出します。この出し分けは `supporterPagesPublished` を見ていません。
- **根拠**: `apps/web/src/features/account/ProfileSupporter.tsx:94`、`apps/web/src/features/account/ProfileSupporter.tsx:108`、`apps/web/src/features/account/AccountPages.tsx:348`、`apps/web/src/features/supporter/supporterApi.ts:21`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 凍結中に契約のある本人（開発のサンドボックス契約など）には、404 になるページへのリンクが出ます（下の「食い違い」）。

## 今日のパズル

### 本番での状態

- Worker の `vars.DAILY_PUZZLE_ENABLED` が `"true"` の環境だけで動きます。本番は `"false"`、開発は `"true"` です。
- 無効の環境では、`/api/daily-puzzles/*` が 404、`/daily/:n/og.png` が 404、管理画面の残り日数が出ません。`/daily` 自体は通常の SPA（検索対象外）として開き、画面は「ページが見つかりません。」を出します。ホームとロビーの入口も出ません。
- 本番の #1 は 2026-12-14 と決まっています。本番 D1 の `daily_puzzles` に問題が入っているかは未確認です。表が空なら `--start-date 2026-12-14` で初回を入れます。
- **根拠**: `apps/worker/wrangler.jsonc:78`、`apps/worker/wrangler.jsonc:167`、`apps/worker/src/routes/dailyPuzzleRoutes.ts:24`、`apps/worker/src/dailyPuzzleOgp/serve.ts:29`、`apps/worker/src/publicAssets.ts:95`、`apps/worker/src/adapters/dailyPuzzle/dailyPuzzles.ts:168`、`docs/specs/daily-puzzle.md:5`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 本番のフラグはまだ `"false"` です。

### 出題の決まり

- 1 日 4 問で、順は将棋・四人将棋・リバーシ・五目並べです（`dailyPuzzleGameIds`）。四人リバーシと四人五目並べは配信しませんが、ルール・見本・生成プログラムは残しています。
- 日付は日本時間で区切ります。回数は #1 から 1 日 1 つ増え、日付と 1 対 1 です。D1 の `daily_puzzles` は `(number, game)` が主キー、`(date, game)` が一意です。
- `GET /api/daily-puzzles/today` と `GET /api/daily-puzzles/:number` は、今日以前の回だけを返します。4 問そろわない回は 404 です。正解手順も一緒に返し、答え合わせは画面で行います。
- 説明文は「将棋の3手詰め、四人将棋の1手詰め、リバーシの終盤の最善手、五目並べの四を続けて勝つ手筋の4問。登録なしでブラウザから解けます。」です。
- **根拠**: `packages/daily-puzzle/src/schedule.ts:3`、`packages/daily-puzzle/src/schedule.ts:12`、`apps/worker/src/db/schema/dailyPuzzles.ts:11`、`apps/worker/src/adapters/dailyPuzzle/dailyPuzzles.ts:23`、`apps/worker/src/routes/dailyPuzzleRoutes.ts:37`、`apps/worker/src/dailyPuzzleOgp/html.ts:7`、`docs/specs/daily-puzzle.md:8`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 答えが画面に渡るので、サーバーでの答え合わせやランキングは作れません（作る場合は配信の形から変える）。

### 問題の補充

- 補充は手動のスクリプト `bun run --cwd apps/worker daily-puzzle:stock -- --env <local|development|production>` です。既定で今日を含めて 14 日分（`--days`）まで、最後の日付の翌日から埋めます。表が空のときだけ `--start-date` が要ります。`--dry-run` は SQL を出すだけです。
- 問題は `packages/daily-puzzle/puzzles/<game>.json` から先頭順に取ります。ゲーム・手番・初期局面・正解の正規化 JSON の SHA-256 を `puzzle_key` とし、D1 に残るキーと同じ問題は使いません。
- 入れる予定の問題はすべて `validatePuzzle` に通し、1 問でも通らなければ何も入れません。どれかのゲームの問題が尽きたら、4 問そろう日までを入れて足りないゲームを表示します。
- 配信が止まっていた場合は、抜けた過去の日付も順に埋めます。その日の連続日数は切れます。
- `--dev-samples` は問題ファイルのないゲームに見本を毎日使います。`production` とは併用できません。
- 残り日数（今日より後の日付の数）を管理画面の KPI の上に出し、7 日未満で警告の色にします。
- 問題の生成は `packages/daily-puzzle/generator` で手動実行し、CI では生成しません。
- **根拠**: `apps/worker/scripts/stockDailyPuzzles.ts:96`、`apps/worker/scripts/dailyPuzzleStockPlan.ts:39`、`apps/worker/scripts/dailyPuzzleStockPlan.ts:77`、`apps/worker/scripts/dailyPuzzleStockPlan.ts:109`、`apps/worker/src/admin/routes.ts:40`、`docs/development.md:72`、`docs/architecture.md:18`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 1 日分ずつ別の `wrangler d1 execute` で入れるので、途中で失敗すると前の日の分は入ったまま残ります（スクリプトは補充済みの日を表示します）。補充は定期処理ではないため、運営が 14 日ごとに実行しないと配信が止まります。

### 画面と入口

- `/daily` は今日の回、`/daily/:n` はその回です。未ログインでも遊べます。`/daily` は日本時間 0:00 とタブ再表示で日付を確かめ、変わっていれば今日の回へ切り替えます。
- 4 つのタブ（クリアはチェック、降参は旗）、正しい手には応手を自動で進め、まちがえたら「ちがいます。最初の局面に戻します。」を出して初期局面に戻します。まちがいの回数は数えません。
- 「降参して答えを見る」で確認後に降参です。終えた問題は解き直せず、正解手順を前後に見直せます。
- 4 問を終えると「4問中○問クリア」、連続日数・最長・クリア率、X 投稿とコピー、「CPUと一局遊ぶ」を出します。共有文は `TetraBoard 今日のパズル #12（12/10）`、`将棋🟩 四将🟩 リバ🟩 五目⬛`、`4問中3問クリア ・ 連続2日`、共有リンク（`/daily/回数?ref=share`）の 4 行です。共有リンクのドメインは `VITE_PUBLIC_ORIGIN`（既定 `https://tetraboard.net`）です。
- ホームに「今日のパズル #n」のカード、配信中の 4 ゲームのロビーに小さな入口（`/daily?game=…`）を置きます。今日の回を取得できたときだけ出します。
- **根拠**: `apps/web/src/features/dailyPuzzle/DailyPuzzlePage.tsx:207`、`apps/web/src/features/dailyPuzzle/DailyPuzzlePanel.tsx:171`、`apps/web/src/features/dailyPuzzle/DailyPuzzleSummary.tsx:36`、`apps/web/src/features/dailyPuzzle/DailyPuzzleCard.tsx:55`、`apps/web/src/seo/lobbyMetadata.ts:3`、`docs/specs/daily-puzzle.md:26`、`docs/specs/daily-puzzle.md:38`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 盤は各ゲームのルールだけを読む軽量版（`apps/web/src/features/dailyPuzzle/boards/`）で、CPU を遅延チャンクに入れない決まりがあります（`docs/architecture.md:17`）。

### 記録と連続日数

- 結果は「クリア」「降参」で、1 問につき最初の結果だけを残します。
- 端末には localStorage の `tetraboard:daily-puzzle:v1` に回ごとの結果・終了時刻・開いた問題を保存します。古い回も消しません。
- Google・X・Discord でログインした登録者は、`POST /api/daily-puzzles/:n/results` で結果を送り、アカウントの `daily_puzzle_results` に保存します。時刻はサーバーの受信時刻です。画面を開いたときに未送信の端末記録を `POST /api/daily-puzzles/results/import`（最大 600 件）で引き継ぎます。その回の日付より前や未来の時刻の結果は捨て、既にある結果は上書きしません。ゲストは端末だけに保存し、登録時に引き継ぎます。
- 連続日数は、その日の回の 4 問をその日のうち（`on_day=1`）に終えた日を数えます。今日を終えていれば今日から、まだなら昨日からさかのぼります。最長は同じ条件の最長の連続です。クリア率は終えた問題に対するクリアの割合（整数に切り捨て）です。
- 退会で `daily_puzzle_results` を消します。
- **根拠**: `apps/web/src/features/dailyPuzzle/dailyPuzzleRecord.ts:13`、`apps/worker/src/routes/dailyPuzzleRoutes.ts:63`、`apps/worker/src/routes/dailyPuzzleRoutes.ts:85`、`apps/worker/src/adapters/dailyPuzzle/dailyPuzzles.ts:70`、`apps/worker/src/adapters/dailyPuzzle/dailyPuzzles.ts:131`、`packages/daily-puzzle/src/schedule.ts:20`、`apps/worker/src/flows/accountPurge/deletionCleanup.ts:58`、`docs/specs/daily-puzzle.md:58`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 端末の記録はアカウント別の欄（`accountResults`、`claimedBy`）を持ち、同じ端末で別アカウントへ二重に引き継がない作りです。

### 共有用の画像とページの情報

- `/daily/:n` の初期 HTML に、タイトル `今日のパズル #12（12/10） | TetraBoard`、説明文、canonical、OGP、`summary_large_image` を入れます。`/daily` はタイトル `今日のパズル | TetraBoard` と将棋の固定画像です。本番だけ `index,follow` です。サイトマップには載せていません。
- `/daily/:n/og.png` は 1200×630 の PNG で、その回の将棋の問題の初期局面と「今日のパズル #n」を Worker が合成します。Cache API に 1 日（キーに版 `v=3`）、`Cache-Control: public, max-age=86400` です。今日より後や存在しない回は 404、合成に失敗したら将棋の固定画像へ 302 で転送します。
- 素材は `apps/web/public/assets/ogp/daily/` で、`apps/worker/scripts/dailyPuzzleOgpAssets.ts` で作り直します。
- **根拠**: `apps/worker/src/dailyPuzzleOgp/html.ts:10`、`apps/worker/src/dailyPuzzleOgp/serve.ts:22`、`apps/worker/src/publicAssets.ts:151`、`docs/specs/daily-puzzle.md:47`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 絵柄を変えたらキャッシュキーの版（`serve.ts:5`）を上げないと古い画像が 1 日残ります。

## 食い違い・未決・見直し候補

### docs と実装の食い違い

- 決済仕様は「既存契約の通常解約は引き続きサイトで受け付けます」「申込の受付状況は `/supporter` で示します」としていますが、凍結中は `/supporter` と `/account/supporter` が 404 で、解約画面に入れません（API は応答します）。docs: `docs/specs/payments.md:9`、`docs/specs/payments.md:10`。実装: `packages/protocol/src/supporter.ts:105`、`apps/web/src/app/router.tsx:231`。
- 凍結中も、契約のある本人のマイページには `/account/supporter` への「契約管理へ」が出て、押すと 404 です。ADR 0025 は両ページを閉じるとだけ書いています。docs: `docs/adr/0025-premium-freeze.md:18`。実装: `apps/web/src/features/account/ProfileSupporter.tsx:51`、`apps/web/src/features/account/ProfileSupporter.tsx:108`。
- ADR 0016 は申込の条件を「Google か Discord と連携したアカウント」としていますが、実装は X（`twitter`）も含みます。仕様（payments.md）は X を含めており、ADR だけが古いままです。docs: `docs/adr/0016-stripe-payments.md:7`。実装: `apps/worker/src/db/oauthCredentialProviders.ts:2`。

### 未決

- 本番で今日のパズルを有効にする日（#1 = 2026-12-14）の切り替えは未実施です（本番の初回補充の有無は未確認）。`apps/worker/wrangler.jsonc:78`、`docs/specs/daily-puzzle.md:6`
- Premium の凍結を解く時期は決まっていません。解くときは 3 文書と提示版の日付を作り直します。`docs/adr/0025-premium-freeze.md:31`、`docs/runbooks/deploy.md:231`
- サポーターの盤の外観の選択欄の並びは開発者の確認待ちです。`docs/specs/room.md:200`
- 退会後に契約や Checkout の識別子を保持する期限は未決です。`docs/adr/0016-stripe-payments.md:26`
- 本番 Worker に Stripe の接続 Secret が登録済みかは未確認です。`docs/runbooks/deploy.md:223`

### 見直し候補

- 通知（`notification_events`、`account_notification_reads`）は期限なしで増え続けます。全体通知は宛先 1 行ですが、返信・バッジ・大会は本人ごとに 1 行です。`README.md:659`、`apps/worker/src/flows/accountPurge/deletionCleanup.ts:51`
- 通知とバッジのトーストが別の台帳・別の既読を持ち、同じバッジがトーストとベルの両方に出ます。Tetra の共通通知へ寄せるときに一本化を検討できます。`apps/worker/src/adapters/community/badgeEvents.ts:3`、`apps/worker/src/adapters/record/badgeNotifications.ts:6`
- 今日のパズルの補充が手動で、14 日以上放置すると配信が止まります。定期処理化か警告の通知を検討できます。`apps/worker/scripts/stockDailyPuzzles.ts:96`、`docs/specs/daily-puzzle.md:23`
- 表示・サウンド設定と盤の外観は端末保存だけで、端末間で同期しません。Tetra ID 導入時にアカウント保存へ移すかを決める候補です。`apps/web/src/shared/browserSettings.ts:1`、`apps/web/src/shared/boardAppearanceSettings.ts:4`
- 決済は 24 表と多数の Secret を持つ大きな仕組みで、本番では一度も使われていません。Tetra で共通課金にするなら、TetraBoard の作りを移すか作り直すかを先に決める必要があります。`apps/worker/src/adapters/payments/`、`docs/adr/0016-stripe-payments.md:30`
- 今日のパズルの残り日数は日付の数だけを数え、その日に 4 問そろっているかは見ません。`apps/worker/src/adapters/dailyPuzzle/dailyPuzzles.ts:170`
