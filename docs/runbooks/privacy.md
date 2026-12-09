# プライバシーと退会の運営

この手順は `docs/development.md` の「プライバシー・規約・退会の実装計画」の「公開前・運営・障害復元の手順」から移しました（TB-150、2026-11-18）。1、2、4 は公開前に行った確認で、設定を変えたときにやり直します。

1. 開発環境で `0014_privacy.sql` とコードを適用し、旧access tokenの変換完了、毎時処理、D1・DO・R2の削除・解除失敗の再試行を確認します。未完了ジョブの件数・最終試行時刻を運営者が調べ、内容・メール・トークンをログやIssueに転記しません。
2. Google／Discordの実OAuthで同じ本人・取消・別人・期限切れ・在室拒否・全端末失効・新規再登録を確認します。scopeとURLをコンソール設定に合わせます。Googleのホームページは `https://tetraboard.net/`（総合ロビーの公開で変更。[仕様](../specs/privacy.md#文書同意問い合わせ)）、ポリシーは `https://tetraboard.net/privacy`、規約は `https://tetraboard.net/terms` とし、所有ドメインを確認します。開発と本番のOAuthプロジェクトの分離も確認します。
3. 運営者が `support@tetraboard.net` の受信・返信と窓口の継続管理を確認します。削除依頼は対象URL・本人の事情を確認し、同名ゲストだけで本人と断定しません。本文や転載の個人情報を個別に確認し、処理内容と必要な証拠保持期限を本人へ案内します。残す開発課題は個人情報を除いてIssueへ移します。
4. CloudflareのD1復元可能期間、R2とログの保存・閲覧権限・処理先・保存期間を実設定で確認し、公開文書へ必要な具体値を反映します。自動テストのローカルR2削除を提供者のバックアップ消去と扱いません。
5. 障害復元は下の「障害復元時の OAuth 再開条件」に従い、公開経路と退会ジョブからの新たな書き込みを止めてから、受付後の削除台帳、未完了ジョブ（`deletion_revocations` の解除状態と暗号化済み資格、`deletion_revocation_attempts` の送信記録、`deletion_provider_holds` の再登録保留を含む）、有効な `deletion_provider_releases` と画像の削除先索引を保護された保存先へ確保します。D1／DOを復元したら公開停止を維持して新しいコードとマイグレーションを適用し、確保した削除済み識別子・旧部屋世代の対応を戻します。退会の台帳（`deleted_accounts`）の行は `completed_at_ms` を NULL（未完了）にして入れ直してください。毎時の退会の処理が、未完了の退会について受付のときと同じ伏せ字と削除をやり直します（D1 のトリガーは TB-155 で消したので、行を入れ直すだけでは伏せ字になりません）。そのうえで、棋譜・索引・DO・R2・認証が戻っていないことを検証してから再開します。削除台帳まで古い時点へ巻き戻して公開しません。

実OAuth・メール受信・提供者バックアップ／ログ設定・実機の文章と操作の確認は自動テストでは保証せず、確認したときは記録を残します。

両社連携の退会では、外部解除の応答を失った場合も、サービス内のプロフィール・メール・外部識別子・記録の削除を進めます。未確認のプロバイダーの暗号化済み解除資格は `deletion_revocations` に、同じ資格を処理中に再登録させないための鍵付きハッシュは `deletion_provider_holds` に残ります。受付直後の処理と毎時処理は、プロバイダーごとに解除台帳の実行権を取得します。実行者が停止した場合は、実行権の期限後に次の試行で引き継ぎます。毎時処理は未確認の側の解除を再試行します。解除の成功が確定し、過去の解除要求が新しい認可に影響しなくなったプロバイダーから、その側の再登録保留を解きます。もう一方の解除やサービス内の削除が残る間、退会全体は処理中です。

処理中が続くときは、受付時刻、最終試行時刻、未確認のプロバイダー、未確定の送信記録の件数を調べます。送信後の停止や通信断で過去の要求が先方に遅れて届く可能性があるときは、後の試行で成功してもその側の保留を続けます。トークンと外部識別子をログへ出しません。資格が期限切れか解除済みかを区別できない `invalid_token` だけでは、両社連携の退会を完了扱いにできません。再試行で確定できない場合は運営がプロバイダー側の解除結果を調査します。過去の各要求を確認できる外部の証跡と確認手段は未検証です。確認前に解除台帳や再登録保留を消すと、旧ジョブが再登録者の認可を取り消すおそれがあります。

両社いずれの解除でも、その前から進行中だった認可を再登録・追加連携へ持ち越せないよう、解除を確定した側の鍵付き照合値と確定時刻を認可手続きの最大寿命まで照合に使います。照合期間は10分です。期限切れの行は同じ資格の新規登録・追加連携の確定処理時と毎時の定期処理で物理削除します。こうした登録・連携がないとき、正常時の物理保持は解除確定から最大約70分です。定期処理が失敗した場合は次回の回収を待ちます。期間を過ぎた認可手続きは行の回収後も使えません。解除の成功応答を受けた後も、取得した新しいアクセストークンでプロバイダーの本人情報を確認します。成功応答から先方での反映が完了するまでの時間は未確認です。[Google のトークン解除](https://developers.google.com/identity/protocols/oauth2/web-server#tokenrevoke)・[Discord のトークン解除](https://docs.discord.com/developers/topics/oauth2#token-revocation-example)

## 決済証跡の保存

受付開始前に、開発者が申込・提示版・同意・解約・退会時の課金停止・返金を照合する識別子と証跡の保存先、期限を判定する方法、期限を過ぎた記録の削除と復元時の扱いを確認します。本人に結び付いた記録は契約終了から5年、退会時は課金停止と返金の処理が完了してから5年です。課金処理や調査が未確定の行は結果の確定まで照合を続けます。期限を過ぎた証跡は復元時にも削除を適用します。税務上の取引記録は本人との結び付きを外して7年保存する方針です。保存先・対象・起算日は税理士に確認します。

## サポーターの退会が処理中の場合

既存の削除・OAuth 解除と決済側の残件をそれぞれ確認します。受付時刻、Stripe の契約終了、受付後に確定した支払い、既に成功した返金額を同じ環境で突き合わせます。本人に案内するのは、受付票の現在の状態と確認済みの結果です。受付や Stripe の返金作成だけをもって、返金完了やカード明細の反映日を案内しません。

受付と決済確定が同じ秒で順序が不明な場合は、元の受付と元決済の証跡から運営が前後を確認します。確認できない間は保留を続けます。返金の成否不明・既存の部分返金がある場合は、同じ決済のすべての返金を再確認し、成功合計と必要額を突き合わせます。完了済みの受付で追加の対象決済や返金失敗を確認した場合も、同じ受付の処理を再開します。長期間保留した場合の担当と連絡基準は販売開始前に確かめます。[決済の検証・復元](deploy.md#退会時の課金停止と返金の確認)

決済と受付の順序を判定できず保留したときは、次の手順で照合します。

1. 現在の Google 管理者セッションで、同一 Origin の `POST /api/admin/payments/withdrawals` に対象の `accountId` を送ります。未解決の一覧に続きがあれば `nextCursor` を `after` に渡します。受付時刻、要求世代、元の決済・Charge と通貨・実入金額を照合します。本人の退会状況 API はこれらの情報を表示しません。
2. `same_second`、`payment_time_unknown`、`payment_time_conflict` では、元の Charge の作成秒（確定し得る下限）、InvoicePayment の入金計上秒、元のカード支払いの証跡を照合します。成功した PaymentIntent の配賦では、入金計上秒の終わりが上限です。Charge を直接参照する配賦ではこの上限を使えません。後から請求に付けた支払いには元の決済時刻を使います。確認できた支払と元の受付の前後を `before`、`after`、まだ不明なら `unknown` とします。同一 Origin の `POST /api/admin/payments/withdrawals/resolve` に `accountId`、一覧の `requestedAtMs` と `generation`、`paymentId`、`chargeId`、`captureNotBeforeMs`、`paidAtMs`、`amount`、`currency`、`decision`、保護された根拠の参照 `evidenceRef`、`confirm: true` を送ります。参照には個人情報、受付票、秘密を含めません。409 のときは再取得し、対象と新しい世代を確認します。
3. 202 を受けた後も同じ受付の結果を確認します。受付後と確認した支払は、既に成功した返金を含む合計が対象額に達したことを Stripe で確かめます。受付前ならこの理由での返金はありません。時刻を確定できなければ保留を継続し、次に確認する証跡を運営内で引き継ぎます。

### 解約後に未収請求・未請求項目が残った場合

1. 元の受付の要求世代、Stripe アカウント・モード、Customer、契約、当時の価格と明細から、対象の Invoice と Invoice Item を特定します。契約の親参照がなく、同じ Customer と対象価格に一致する項目は、最初の照合ですでに別請求に載っていても調査対象です。一覧の項目 ID と紐付いた請求 ID から、現在の明細と支払を確認します。価格の一致だけで移動先の請求を取り消したり、返金したりしません。項目が現在指す請求では、項目の親契約、同じ項目 ID の明細が示す契約、請求の親契約を照合します。現在の請求でも旧請求でも、各明細の `parent.type` が選ぶ `invoice_item_details` または `subscription_item_details` の `invoice_item` と `subscription` を確認します。明細の後続ページも確認し、不一致や未反映があれば、入金0円の draft・open の請求でも項目 ID と請求 ID を元受付に残して処理中を維持します。旧請求から項目が外れた場合は、その請求の明細を最後まで確認し、記録済みの配賦と元の支払を再取得します。現在の請求が終端になった場合も、未確定の支払と帰属不明の入金を調べてから再照合します。[請求明細の取得](https://docs.stripe.com/api/invoice-line-item/retrieve)
2. 解約後の `auto_advance=false` は自動回収の停止を表します。未収請求を運営が個別に止める場合は、対象明細・金額・入金・進行中の試行を確認し、権限者が判断した対象だけを Stripe 側で処理します。定期契約の draft 請求は削除できません。無効化する判断が承認された場合は自動回収を停止した状態を維持し、運営が個別に確定・無効化を行い、対象 Invoice の `void`、元の支払の状態と入金履歴を再取得します。回収不能の記録だけでは後から支払えるため、`uncollectible` は終端にしません。既定 InvoicePayment の PaymentIntent の操作は元請求を通じて行います。[解約後の請求](https://docs.stripe.com/billing/subscriptions/cancel)・[draft の削除条件](https://docs.stripe.com/api/invoices/delete)・[請求の無効化](https://docs.stripe.com/api/invoices/void)・[請求状態](https://docs.stripe.com/invoicing/overview)
3. 未請求または draft 請求上の項目を権限者が個別に削除した場合は、追跡済みの対象 ID、同じ環境・Customer の署名付き `invoiceitem.deleted` と、個別取得で項目が消えていることを照合します。pending 一覧の空振りや単独の取得失敗は削除の証拠になりません。すでに別の請求へ載っている場合は、その請求、対象明細、支払履歴を追います。無関係な明細が混在する場合は操作を保留します。[Invoice Item の削除](https://docs.stripe.com/api/invoiceitems/delete)
4. Stripe の処理後、管理者は同一 Origin の `POST /api/admin/payments/withdrawals/reconcile` に一覧の `accountId`、`requestedAtMs`、`generation` と `confirm: true` を送り、元の受付を再照合します。409 は一覧を取り直します。202 は再照合の受付です。同じ受付で停止の実状態と、実際に回収した決済に必要な返金の成功を確かめます。受付を完了させるために調査行を消したり、Stripe の操作前に照合済みとして記録したりしません。

## 保有個人データに関する照会

個人情報保護法32条の事項は、既存の窓口 `support@tetraboard.net` で、本人の求めに応じて遅滞なく回答します。特定商取引法に基づく表記の開示請求（件名「特定商取引法に基づく表記の開示請求」）とは別の照会として扱います。[個人情報保護委員会の通則編 3-8-1・3-8-7](https://www.ppc.go.jp/personalinfo/legal/guidelines_tsusoku/#a3-8-1)

回答できるようにしておく事項（法32条1項、政令10条）:

- 事業者の氏名または名称と住所（法人の場合は代表者の氏名）
- すべての保有個人データの利用目的
- 利用目的の通知の求めや、開示・訂正・利用停止などの請求に応じる手続（手数料を定めた場合はその額）
- 安全管理のために講じた措置（支障を及ぼすおそれのあるものを除く）。ガイドラインは「ガイドラインに沿って実施している」とだけ答えることを適切でないとしています。
- 苦情の申出先（認定個人情報保護団体の対象事業者の場合は、その団体の名称と申出先）

回答の資料と事業者の実データは開発者が管理し、リポジトリ、PR、Issue、ログに書きません。

照会と請求で対応を分けます。

- 上の事項の照会には、本人確認や、ログイン・購入の証跡を求めずに回答します。
- 本人の保有個人データについての請求（利用目的の通知、開示、訂正、利用停止、第三者提供記録の開示など）は、対象を特定し、本人または代理人（法定代理人、本人が委任した代理人）であることを確かめてから応じます。確認のために求める情報は、保有している情報に比べて必要以上に多くしません。同名のゲストがいるので、名前だけで本人と断定しません。

本番に3文書を公開する前に、開発者が回答の方式と資料を用意し、窓口で照会と本人データの請求を分けて応じられることを確かめ、確かめた日と結果だけを記録します（[配信の手順](deploy.md#サポーターの条項と特定商取引法に基づく表記の初回配信)）。

## 障害復元時の OAuth 再開条件

1. 復元する環境と対象D1を識別し、書き込み元を停止します。復元中のD1とは別に受付の停止を維持し、復元した時点の設定が有効でも古い認可を受け入れないようにします。定期処理と進行中の解除について、送信済み・応答不明の試行を含む最後の状態を確認します。D1の復元は進行中のDBクエリを取り消します。既にプロバイダーに送ったHTTPの結果は退会台帳と送信記録で別途照合します。[Cloudflare D1 の復元](https://developers.cloudflare.com/d1/reference/time-travel/#restore-a-database)
2. 元DBに既に送信した解除の結果を取り込み、退会台帳の更新を元DB上で固定します。占有期限が切れても送信済みの要求の結果が未確認なら、固定と退避先の開放を保留します。固定した元DBと同じ環境・整合時点の退避データから、通常の削除台帳に加えて、まだ有効な `deletion_provider_releases` の `provider`・`subject_hash`・`released_at_ms` を戻します。元と同じHMAC鍵を利用できることを確かめます。対象プロバイダーと鍵付き照合値の組で照合し、退避側・復元側の新しい方の確定時刻を保持します。復元した日時を確定時刻に使うと本来の10分の期限が延びます。保護した退避元で有効な組と時刻について、欠落や古い時刻が残る件数が0になることを確認します。件数の総数が同じだけでは照合できません。外部ID・メール・トークン・HMACをログやチケットに転記せず、作業用の退避データは確認後に廃棄します。
3. 退避データの完全性、HMAC鍵の一致、旧解除の送信状況を確認できない間は、OAuth新規登録・追加連携の書き込みを閉じておきます。元の資格を推定したり未確定の解除を完了扱いにしたりしません。最後に安全を確認した時点を新しい開始境界とし、それより前に始まった認可では、通常登録・追加のどちらにも資格を書き込めないことを確認して公開を再開します。

### 復元時の操作

以下のコマンドはリポジトリのルートで `mise exec -- bun scripts/ci/oauthBoundary.ts` に続けて実行します。操作担当者は対象環境のCloudflare認証と、サービス提供時に使った `BETTER_AUTH_SECRET` を保護された端末で用意します。確認ファイルと退避ファイルはアクセスを制限したディレクトリに新規作成します。

| 順序 | 操作 | 確認すること |
| --- | --- | --- |
| 1 | `inspect <環境> <停止確認>` → `drain <環境> <停止確認>` | 先に対象環境の公開ルートと旧Workerの退会受付・送信元を隔離する。確認ファイルの `blockers` で件数を確認し、旧形式・単一登録の未処理資格や結果不明の互換送信、送信記録のない取得済みの実行権がある間は元の経路で処理する。確認ファイルに `approved`、`publicTrafficStopped`、`checkedAtMs`、`record` を記入。元DBで新規の退会受付・実行権取得・外部送信を止める。既送信の応答はこの段階で元DBに取り込む。 |
| 2 | `inspect <環境> <固定確認>` → `seal <環境> <固定確認>` | 旧受付と旧解除の開始停止、既送信の外部要求の結果を確認し、`priorIntakeStopped`、`priorRevocationStartsStopped`、`externalRequestsAccountedFor` を記入する。結果の取り込み後に元DB上で台帳を固定する。未確定の送信が残る場合、占有期限が過ぎても固定できない。成功した別の試行を、この送信の結果として使わない。 |
| 3 | `inspect <環境> <退避確認>` → `capture <環境> <退避確認> <復元先DBのUUID> <退避ファイル>` | 元DBの段階が `sealed` になり、D1の固定時刻が記録されたことを確認する。停止に関する記録を照合し、サービス提供時のHMAC鍵について `sameServingHmacKey` を確認。固定した元DBを後の照合にも使う。 |
| 4 | 公開経路に割り当てていない別DBにデータを復元し、復元先に配信する Worker の全 migration を適用 | 元DBの固定済み制御行は元DBに残す。別DBに復元した対象データへ、退避した削除台帳と未完了ジョブ、画像索引を戻して照合する。署名付き退避ファイルには有効な解除確定値と照合情報がある。既存の退避対象の内容は別途復元する。 |
| 5 | `inspect <環境> <取込確認> <復元先DBのUUID>` → `stage <環境> <取込確認> <復元先DBのUUID> <退避ファイル>` | 復元先が非公開で、退避元と台帳・鍵が対応することを確認。`targetDetached` と `snapshotAndLedgersVerified` を含め、確認できた項目だけを記入する。署名・環境・DB・停止世代を照合して確定値を引き継ぐ。 |
| 5の後 | [金色の枠の設定を引き継ぐ](#金色の枠の設定を引き継ぐ) | 復元先を非公開のまま、固定した元DBの最新の設定を引き継ぐ。アカウントごとの行の有無と値を照合する。 |
| 5の後 | [プロフィールのヘッダー画像を引き継ぐ](#プロフィールのヘッダー画像を引き継ぐ) | 復元元・復元先の画像回収を止めたまま、固定した元 DB の現行版・削除済み版と R2 の内容を照合する。欠落、余分、不一致が1件でもあれば手順6へ進まない。[決済の復元手順](deploy.md#d1-復元後の決済の再照合)で復元先の資格照合と `restoring` 中の Checkout・退会の照合を完了する。 |
| 6 | `inspect <環境> <再開確認> <復元先DBのUUID>` → `reopen <環境> <再開確認> <復元先DBのUUID> <退避ファイル>` | 元DBの固定、未完了ジョブと有効な確定値を照合して、復元先に再開時刻を記録する。対応するWorkerの `APP_DB` と `OAUTH_WRITE_DB_ID` を復元先へ向ける。公開停止を維持し、手順5で画像の照合を終えた復元先だけで定期処理を再開する。退会ジョブと画像回収の後、棋譜・索引・DO・R2・認証・金色の枠・ヘッダー画像に削除対象の参照がないことを確かめる。決済の公開再開条件とヘッダーの公開前確認をともに満たしてから外部の経路を開く。 |

旧形式の未完了ジョブは、復元先を隔離して書き込み元が停止している間に、`deleted_accounts` に元のID・受付情報で行を戻し、保護した元データから同じ行の `provider` と暗号化済み `revocation_token` を復元します。稼働中の旧版と同じ受付INSERTは0069で拒否されます。対応する保留・解除状態・送信記録が元DBと一致したことはツールが確認します。受付行・画像索引・削除済み識別子など、既存の復元対象全体の一致は担当者が別途確認して記録します。

各確認で、`checkedAtMs` は条件を確認した時点のD1時刻（`inspect` の `now`）、`record` は機微情報を含まない運用記録の参照先です。`approved` を含む各確認項目は真偽値です。CloudflareのTime Travelは指定DBをその場で上書きします。この手順では元DBを照合に使うため、元DBを上書きせず、保護された退避から別DBへ復元します。復元先を公開経路から隔離できない場合、保護された削除台帳等を欠く場合、または外部要求の状態を確認できない場合は公開を保留します。[Cloudflare D1 の入出力](https://developers.cloudflare.com/d1/best-practices/import-export-data/)

元DBに接続できない場合や、既送信の解除の結果を確定できない場合は、復元先へのルーティングを切り替えず、復元先でのOAuth新規登録・追加連携の書き込みを保留します。解除資格や保留を手作業で消して再開条件を通してはいけません。復元対象とは別に健全な提供経路がある場合は、その経路の既存ログインを継続します。隔離した復元先からの公開は、削除済みデータの再出現を防ぐ確認を終えてから行います。

0070対応版は、単一登録・旧台帳の解除についても、送信を許可した試行のランダムなIDを残します。その試行の結果を取り込むと記録が消えます。後の再試行で通常の退会が完了した場合も、前の送信の結果が不明なら元DBの固定は保留します。0070以前に記録されなかった外部送信は、対応版の配信と排出の運用記録で確認します。

固定した元DBは退避証跡として隔離し続けます。復元先の確認が終わった後は、保護した退避ファイルと元DBを運営の復旧・保持手順に従って廃棄します。公開中の復元先では、解除確定から10分の照合と既存の毎時回収を継続します。

#### 金色の枠の設定を引き継ぐ

1. 復元先に `0079_supporter_avatar_frames.sql` を含む migration を適用し、退会台帳を戻してから `stage` を終えます。公開経路に割り当てていない復元先を `restoring` のまま使います。作業を始める前と反映直前に、`inspect` の環境・両DBのUUIDを退避時の記録と照合し、両DBで次を確認します。元DBは `sealed` で固定時刻も一致し、復元先は対応する別のUUIDで `restoring` であることが必要です。確認できないときは設定を反映せず、公開停止を続けます。

   ```sql
   SELECT database_id, phase, sealed_at_ms FROM oauth_write_boundary WHERE id = 1;
   ```

2. 固定した元DBから、退会済みを除く設定行をアカウントID順に100件ずつ取得します。最初の `?1` は空文字列、次のページでは前ページ末尾のIDです。資格が切れている人の明示オフも引き継ぎます。

   ```sql
   SELECT f.account_id, f.enabled, f.updated_at_ms
   FROM supporter_avatar_frames AS f
   WHERE f.account_id > ?1
     AND NOT EXISTS (SELECT 1 FROM deleted_accounts AS d WHERE d.id = f.account_id)
   ORDER BY f.account_id
   LIMIT 100;
   ```

   ページごとに、復元先で次の文の `?1` に取得したIDのJSON配列を渡します。退会台帳を照合済みの復元先で `withdrawn = 0` かつ `present = 1` の行だけを取込対象にします。退会していない本人が復元先に見つからない場合は、アカウントの復元を確認してから再開します。[D1でのJSON配列の照会](https://developers.cloudflare.com/d1/sql-api/query-json/#expand-arrays-for-in-queries)

   ```sql
   SELECT j.value AS account_id,
          EXISTS (SELECT 1 FROM deleted_accounts AS d WHERE d.id = j.value) AS withdrawn,
          EXISTS (SELECT 1 FROM user AS u WHERE u.id = j.value) AS present
   FROM json_each(?1) AS j;
   ```

   D1 Query API の `params` で値を渡せます。取得結果はアクセスを制限した作業用データとして保護し、環境・両DBのUUID・元の固定時刻に対応付けます。元DBの照会が末尾の空ページまで成功し、各ページの全IDを復元先で確認してから反映へ進みます。[D1 Query API](https://developers.cloudflare.com/api/typescript/resources/d1/subresources/database/methods/query/)

3. 復元先だけに次の作業表を作り、抽出結果を読み込みます。作業表の各アカウントの行・値・保存時刻が、保護した作業用データと一致することを確認します。値はパラメーターで渡すか、SQLite の `quote()` で SQL リテラルにした保護ファイルで渡します。Wrangler で SQL を読み込む場合は、確認した復元先を指定して `d1 execute --remote --file` を使います。[Wrangler の実行オプション](https://developers.cloudflare.com/d1/wrangler-commands/#d1-execute)

   ```sql
   CREATE TABLE restore_supporter_avatar_frames (
     account_id TEXT NOT NULL PRIMARY KEY,
     enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
     updated_at_ms INTEGER NOT NULL
   );
   ```

   照合できた作業表を使い、復元先の対象アカウントに元DBの設定を上書きします。元DBに設定行がなく復元先だけに残っていた行は削除します。復元先の在籍・退会状態は反映時にも確認します。途中で失敗した場合は隔離を続け、作業表を照合し直して両方の文を再実行します。

   ```sql
   INSERT INTO supporter_avatar_frames (account_id, enabled, updated_at_ms)
   SELECT s.account_id, s.enabled, s.updated_at_ms
   FROM restore_supporter_avatar_frames AS s
   WHERE EXISTS (SELECT 1 FROM user AS u WHERE u.id = s.account_id)
     AND NOT EXISTS (SELECT 1 FROM deleted_accounts AS d WHERE d.id = s.account_id)
   ON CONFLICT (account_id) DO UPDATE
   SET enabled = excluded.enabled, updated_at_ms = excluded.updated_at_ms;

   DELETE FROM supporter_avatar_frames
   WHERE EXISTS (SELECT 1 FROM user AS u WHERE u.id = supporter_avatar_frames.account_id)
     AND NOT EXISTS (
       SELECT 1 FROM deleted_accounts AS d WHERE d.id = supporter_avatar_frames.account_id
     )
     AND NOT EXISTS (
       SELECT 1 FROM restore_supporter_avatar_frames AS s
       WHERE s.account_id = supporter_avatar_frames.account_id
     );
   ```

4. 復元先で、対象アカウントごとの行の有無・`enabled`・保存時刻の不一致が0件であることを確かめます。設定行の総数が一致するだけでは照合になりません。抽出・取込・照合を終えていない空の結果を既定オンとして扱わず、金色の枠を含む公開を止めたままにします。

   ```sql
   WITH eligible AS (
     SELECT u.id FROM user AS u
     WHERE NOT EXISTS (SELECT 1 FROM deleted_accounts AS d WHERE d.id = u.id)
   ), expected AS (
     SELECT s.account_id, s.enabled, s.updated_at_ms
     FROM restore_supporter_avatar_frames AS s JOIN eligible AS e ON e.id = s.account_id
   ), actual AS (
     SELECT f.account_id, f.enabled, f.updated_at_ms
     FROM supporter_avatar_frames AS f JOIN eligible AS e ON e.id = f.account_id
   ), missing_or_different AS (
     SELECT * FROM expected EXCEPT SELECT * FROM actual
   ), extra_or_different AS (
     SELECT * FROM actual EXCEPT SELECT * FROM expected
   )
   SELECT COUNT(*) AS mismatched_accounts
   FROM (
     SELECT account_id FROM missing_or_different
     UNION SELECT account_id FROM extra_or_different
   );
   ```

5. 手順6の `reopen` は復元先の書き込みを許可します。公開経路と利用者からの書き込みを引き続き隔離し、退会ジョブを再適用した後に手順4の照合を繰り返します。退会台帳に載る設定行が0件であることも確かめます。

   ```sql
   SELECT COUNT(*) AS withdrawn_settings
   FROM supporter_avatar_frames AS f JOIN deleted_accounts AS d ON d.id = f.account_id;
   ```

   退会者の設定行と不一致の件数がどちらも0件と確認できたら、復元先で `DROP TABLE restore_supporter_avatar_frames;` を実行して作業表を削除し、保護した作業用データを廃棄します。ログ・PR・チケットに転記するのは照合結果と件数に限り、設定値やアカウントIDを転記しません。

#### プロフィールのヘッダー画像を引き継ぐ

1. 元 DB の書き込みを止めて固定時点を記録します。ヘッダーの公開経路を閉じ、元・復元先の両方で画像回収ジョブを止めます。処理中のアップロード・回収が落ち着くまで待ちます。同じ R2 バケットを参照する Worker が古い D1 を基にオブジェクトを削除すると、新しい画像を失います。
2. 手順4・5で退会台帳を復元先へ取り込み、固定時点の元 DB から、退会していない利用者の `profile_headers` と対応する現行の `profile_header_operations` をアカウント順で全ページ取り出します。資格が終了している人の画像と、本人が削除したことを表す画像キーのない現行版も対象です。元・復元先の環境、DB の UUID、固定時点を照合してから、復元先のヘッダーの現行版をこの集合に合わせます。元 DB に現行版がない人の古いポインタ、置換済みの版や退会者の版を残すと、非公開にした画像が再び表示されます。
3. 元・復元先でアカウントごとの現行版、画像キー、内容のハッシュ、公開画像の世代を双方向で照合します。画像のある現行版は、非公開 R2 に同じキーのオブジェクトが存在し、バイトのハッシュが一致することも確認します。削除済みの現行版は空を維持します。未確定の予約を現行版に昇格させず、回収対象と退会時の画像削除予約を引き継ぎます。復元先で退会者の公開参照を外す SQL は下記のとおりです。現行版の欠落・余分・不一致と退会者の公開参照がすべて0件でも、復元先に古い会員資格が残る場合があります。[決済の復元手順](deploy.md#d1-復元後の決済の再照合)に従い、正しい接続先での資格照合と隔離中の復元照合も完了してから手順6に進みます。
4. 照合完了後に手順6の `reopen` を実行します。元 DB の定期処理と公開経路を止めたまま、復元先の定期処理を再開します。退会ジョブとヘッダー回収は同じ定期処理で動きます。退会対象の画像キーが R2 から消え、対象の操作行が0件になったことと、現行版の双方向照合を再確認します。
5. 外部経路を閉じたまま、運営者の隔離内から復元先 Worker の通常の公開 API に未ログインでアクセスします。固定元または決済再照合で資格停止・終了が確認できた対象は、資格のある時に控えた直接 URL の GET・HEAD が404、公開メタデータが200で `{"imageUrl":null}` になることを確かめます。有資格で現行画像のある対象はメタデータの URL で200と照合済みの画像を取得できること、本人削除・退会の旧画像は取得できないことも確認します。接続障害や一律の遮断で確認できない場合、判定が食い違う場合は隔離を続けます。[決済の公開再開条件](deploy.md#d1-復元後の決済の再照合)とこの確認がともに成立した時点で復元先の公開経路を開きます。照合の記録には件数を残し、作業用に取り出したアカウントと画像キーの対応は、保護した場所で検証後に廃棄します。

手順3では、固定元と復元先の操作記録から、退会者に紐づく画像キーの完全集合を保護した場所に控えます。固定元のみに残る退会対象の操作も、復元先に元の識別子・画像キーで引き継ぎます。同じ版またはキーが別の操作に対応する場合は隔離を維持します。台帳を取り込み、現行ポインタを固定元の集合に合わせた後、次の SQL を隔離中の復元先で実行します。退会者のポインタを取り除き、退会前の画像と、ポインタの差し替えで現行版から外れた画像のキーを操作行に保持して再開後の回収へ渡します。

```sql
UPDATE profile_header_operations SET state = 'retired'
WHERE EXISTS (SELECT 1 FROM deleted_accounts AS d WHERE d.id = account_id);
DELETE FROM profile_headers
WHERE EXISTS (SELECT 1 FROM deleted_accounts AS d WHERE d.id = account_id);
UPDATE profile_header_operations AS o SET state = 'retired'
WHERE o.state = 'current' AND NOT EXISTS (
  SELECT 1 FROM profile_headers AS h WHERE h.account_id = o.account_id AND h.version = o.version
);
```

次の抽出を固定元と復元先で別々に実行し、保護した作業環境で結果の差を両方向に取ります。画像の削除も現行版になるため、`object_key` が NULL の行を除外しません。

```sql
SELECT h.account_id, h.version, o.object_key, o.content_hash, o.public_generation
FROM profile_headers AS h
JOIN profile_header_operations AS o ON o.account_id = h.account_id AND o.version = h.version
WHERE o.state = 'current'
  AND NOT EXISTS (SELECT 1 FROM deleted_accounts AS d WHERE d.id = h.account_id)
ORDER BY h.account_id;
```

抽出の前に、復元先に本人と現行の操作があり、退会者のポインタが残っていないことを次の2つの件数がともに0であることを確認します。現行扱いの操作からもポインタを逆引きすることで、古いスナップショットだけに残った操作行を検出します。固定元でも退会台帳にない人の本人と操作を照合します。復元先に本人が欠けている場合は正しいアカウントの復元を確認してから全体を再照合し、不一致を除外して再開することはありません。

```sql
SELECT COUNT(*) FROM profile_headers AS h
LEFT JOIN profile_header_operations AS o ON o.account_id = h.account_id AND o.version = h.version
LEFT JOIN user AS u ON u.id = h.account_id
WHERE u.id IS NULL OR o.version IS NULL OR o.state <> 'current'
   OR EXISTS (SELECT 1 FROM deleted_accounts AS d WHERE d.id = h.account_id);

SELECT COUNT(*) FROM profile_header_operations AS o
WHERE o.state = 'current' AND NOT EXISTS (
  SELECT 1 FROM profile_headers AS h WHERE h.account_id = o.account_id AND h.version = o.version
);
```
