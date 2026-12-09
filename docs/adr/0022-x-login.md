# 0022 X でのログインを、メールを受け取らず、X の API を 1 回だけ呼ぶ形で加える

- 状態: 提案（TB-82）。安全性を下げる判断を含みます（「影響と未決」の 1）。利用者に見える振る舞いは [X でのログインの仕様](../specs/x-login.md) にあります。

## 状況

開発者は 2026-12-09 に、X（旧 Twitter）で登録、ログイン、ログイン方法の追加をできるようにしたいと伝えました。開発者は X Developer Portal に開発用のアプリを作りました（Pay Per Use、読むだけ、メールの取得はオフ、ウェブアプリの機密クライアント、OAuth 2.0、スコープ `users.read tweet.read`）。callback は Better Auth のプロバイダ名 `twitter` に合わせ、`/api/auth/callback/twitter` と `/api/account/login-providers/callback/twitter` を登録しました。

調べて分かったこと（2026-12-09 の develop、1d2b6a71）:

- **Better Auth 1.7.5 の `twitter` の既定の動き**: 認可は `https://x.com/i/oauth2/authorize`、コード交換は `https://api.x.com/2/oauth2/token`（Basic 認証）。既定のスコープは `users.read tweet.read offline.access users.email` です。本人情報の取得（`getUserInfo`）は `GET /2/users/me?user.fields=profile_image_url` と `GET /2/users/me?user.fields=confirmed_email` の **2 回**を呼びます。メールが取れないときは `{X の ID}@twitter.placeholder.invalid` の仮のメールを作り、`emailVerified` を false にします。OAuth の callback 1 回ごとに `getUserInfo` を 1 回呼びます。ログイン中のセッションの確認では X を呼びません。
- **X の API の料金**（[料金](https://docs.x.com/x-api/getting-started/pricing)、[課金の仕組み](https://docs.x.com/x-api/fundamentals/post-cap)、2026-12-09 確認）: 前払いのクレジット制で、User の読み取りは返した 1 件ごとに $0.010 です。`GET /2/users/me` の単価は名前では載っていません。本人のデータの割引（$0.001）の一覧にも入っていません（$0.010 になる見込み。未確認）。同じ資源は UTC の 1 日の間は 1 回分だけ課金されます（保証ではない）。失敗した要求は課金されません。残高が尽きると API の要求は失敗します。そのときの HTTP の状態とエラーの形は書かれていません（未確認）。コード交換と取り消しの課金は書かれていません（未確認）。
- **X の OAuth 2.0**（[認可コード](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code)、[ユーザーのアクセストークン](https://docs.x.com/fundamentals/authentication/oauth-2-0/user-access-token)、2026-12-09 確認）: PKCE を使います。アクセストークンは `offline.access` がなければ 2 時間で切れ、更新トークンは出ません。`GET /2/users/me` には `tweet.read users.read` が要ります。取り消しは `POST https://api.x.com/2/oauth2/revoke` に `token` を送り、機密クライアントは Basic 認証で送ります。
- **今のメールの扱い**: `user.email` は NOT NULL で一意です。ログイン方法の追加（[ADR 0021](0021-link-login-method-without-reauth.md)）は、追加先に確認済みのメールを求めます。Discord の新規登録は、メールが取れなければ `email_not_found` で止め、ログイン画面で理由を案内します。メールの一致でアカウントを結び付ける Better Auth の機能は切ってあります。メールはどの画面にも出さず、外部にも渡しません（[ADR 0016](0016-stripe-payments.md)）。
- **プロバイダの一覧が固定の場所**: `('google','discord')` が D1 の部分一意索引（`0065`）とトリガー（`0069` の `oauth_credential_write_boundary`）、管理画面の連携済みの判定、最終ログイン日時、サポーターの条件、退会の各 SQL、`scripts/ci` の点検に直書きされています。型は `LoginProvider`、`DeletionProvider`、web の `SocialProvider` です。
- **初回 JS**: プロバイダのアイコンは `public/assets/auth/` の画像を `<img>` で読み、JS に入りません。2026-12-09 の develop の計測で、余裕が最も小さいのは FourShogiRulesPage（241.89 / 245 KiB）と SupporterPage（236.16 / 240 KiB）です。
- **Web の配信**: web の成果物は開発と本番で同じで、環境ごとの値は持ちません。Worker は HTML の応答に `HTMLRewriter` で `<meta>` を足しています（訪問の計測）。

## 決定

### プロバイダ名と設定

- 内部のプロバイダ名は Better Auth に合わせて `twitter` にします。画面の表示名は「X」です。
- Worker の環境変数は `X_CLIENT_ID` と `X_CLIENT_SECRET`（どちらも secret）です。両方あるときだけ X を有効にします。
- スコープは既定を使わず、`tweet.read users.read` だけにします（`disableDefaultScope`）。`offline.access` と `users.email` は求めません。

### X の API は 1 回の認可につき `GET /2/users/me` を 1 回だけ呼ぶ

- `getUserInfo` を差し替え、`GET /2/users/me`（`user.fields` なし。既定の `id`、`name`、`username` だけ）を 1 回だけ呼びます。メールの 2 回目の呼び出しはしません。プロフィール画像の項目も求めません（使わないため）。
- 戻り値のメールは Better Auth と同じ仮のメール（`{X の ID}@twitter.placeholder.invalid`）、`emailVerified` は false にします。名前と画像は今の登録と同じく保存しません。
- 新規登録の資格の確認（`checkNewCredential`）とログイン方法の追加の確認は、Discord と同じく、コード交換で得た同じトークンで `getUserInfo` が外部 ID を取ったことで足りるとし、もう一度 `users/me` を呼びません。
- 退会の解除資格の確認（複数の方法を連携しているときだけ行う）は今の処理のとおり、期限を過ぎた資格では外部を呼ばずに再認可へ進めます。X の資格は 2 時間で切れるので、期限内で `users/me` を呼ぶのは、再認証の直後などに限られます。
- 呼び出しの回数（1 回 $0.010 として）:

| 場面 | `users/me` |
| --- | --- |
| X で新規登録、ログイン | 1 回 |
| アカウント設定で X を追加 | 1 回 |
| X で登録した人の退会の再認証 | 1 回（ほかの方法も連携していると、解除資格の確認で同じ日にもう 1 回。重複の除外で課金は 1 回の見込み） |
| X を追加した人の退会 | 期限切れなら再認可で 1 回 |
| ログイン中、セッションの延長、退会の取り消し依頼 | 0 回 |

### メールなしで登録と追加を認める

- X は新規登録も、ログイン方法の追加先も、確認済みのメールなしで認めます。Google と Discord の条件は変えません。
- 仮のメールは X の ID ごとに一意で、ほかのアカウントのメールと一致しません。Better Auth のメールによる結び付けは切ってあるので、X で続けて既存のアカウントに入ることはありません。

### その環境に設定があるときだけ X のボタンを出す

- Worker は HTML の応答に、その環境で使えるログイン方法を `<meta>` で足します（例: `google twitter discord`）。web は起動時にこれを読み、X がなければ X のボタンを出しません。API を 1 回増やさず、JS もほとんど増えません。
- これで、develop を本番へ出しても、本番に X の secret を入れるまでは X は見えません。本番用の X のアプリ、callback、ポリシーの改定がそろってから secret を入れます。

### D1 の索引とトリガーに `twitter` を加える

- 前進の migration で、`account_user_login_provider_idx` を `twitter` を含む条件で作り直し、`oauth_credential_write_boundary` も `twitter` を含めて作り直します。`twitter` の行は X の secret を入れるまで作られないので、この migration を X の処理より先に配信します。
- 旧 Worker の追加連携の `ON CONFLICT(userId,providerId) WHERE ...` は索引の条件と同じ式でないと一致しないので、同じ migration で `0065` と同じ条件の `account_user_login_provider_legacy_idx` を先に作ります。旧 Worker へ戻す可能性がなくなってから、別の前進の migration で消します。
- SQL のプロバイダの一覧は 1 か所の定数から作り、`scripts/ci` の点検も同じ一覧を使います。

### 退会の取り消し

- X の取り消しは `POST https://api.x.com/2/oauth2/revoke`、本文は `token`、`Content-Type: application/x-www-form-urlencoded`、Basic 認証（`X_CLIENT_ID:X_CLIENT_SECRET`）で送ります。応答の扱い（成功、`invalid_token`、401、403、429、それ以外）は Google、Discord と同じ表に当てはめます。期限切れのトークンでの X の応答は未確認で、開発で確かめます。
- 退会の再認証で `prompt` を送らない（X が `prompt` に対応するか未確認）。本人の一致は今と同じく外部 ID で確かめます。

### X が使えないとき

- 残高切れや X の障害で `users/me` が失敗すると、Better Auth はログイン画面へ `error=unable_to_get_user_info` で戻します。ログイン画面は、開始した方法を同じタブに覚えておき、X から戻ったときだけ X を名指しした案内にします。
- X の残高と使用量は、開発者が X Developer Console の Billing で見ます。自動の残高の補充や通知の機能があるかは未確認です。運用の手順は [デプロイの手順](../runbooks/deploy.md#x-でのログイン) にあります。

## 却下した案

- **Better Auth の既定の `getUserInfo` をそのまま使う**: 1 回の認可で `users/me` を 2 回呼びます。メールのスコープがないので 2 回目は失敗し、課金されない見込みですが、毎回むだな要求を X に送ります。
- **`users.email` を求め、確認済みのメールを受け取る**: 開発者がメールの取得をオフにしました。受け取るとポリシーに X のメールを足し、退会で消す対象も増えます。メールを使う機能がないので、受け取らない方が少ない情報で済みます。
- **`offline.access` で更新トークンをもらい、退会の取り消しに使う**: 更新トークンは今も保存しない方針です（Google、Discord も保存しない）。持つと漏えいしたときに長く使われます。X の退会は再認可で足ります。
- **X のボタンを常に出し、設定がない環境では「準備中」を返す**: develop を本番へ出した時点で、押しても使えないボタンが本番に出ます。
- **web のビルド時の値で切り替える**: web の成果物は開発と本番で同じなので、環境ごとに作り分けが要ります。
- **X の ID とユーザー名を保存し、プロフィールに出す**: 今の方針（プロバイダの名前、画像を公開プロフィールに使わない）と合いません。

## 影響と未決

開発者の確認が要る点です。1 から 5 は設計者の推奨のとおりで進める前提で、実装 PR はこの確認の後に始めます。

1. **X はメールなしで登録と追加を認める（安全性を下げる判断）**: Discord はメールを設定したアカウントだけを認め、追加先には確認済みのメールを求めています。X はこの条件を満たせないので外します。差: X のアカウントは作るのに電話番号かメールの確認が要る（X 側の仕様。未確認）ものの、TetraBoard ではそれを確かめられません。使い捨ての X アカウントで多くの TetraBoard アカウントを作る、盗んだセッションに使い捨ての X を足す（ADR 0021 の差と同じ大きさ）ことへの守りが、Discord より 1 つ少なくなります。ゲストは今もメールなしで作れるので、作れるアカウントの数への影響は小さいと考えます。推奨: 認める。代わりの案: `users.email` を求めて確認済みのメールを必須にする（ポリシーに X のメールを足し、メールを持たない X の人は使えない）。
2. **その環境に X の secret があるときだけボタンを出す**: 推奨: そうする。代わりの案: 専用の on/off の変数を足す（secret を入れたまま隠せるが、設定が 1 つ増える）。
3. **X だけで登録した人に、ほかの方法の連携を勧める 1 文を出す**: 残高切れの間、X だけの人はログインできないためです。推奨: アカウント設定にだけ出す。代わりの案: 出さない。マイページにも出す。
4. **ポリシーと規約に X を加え、同意の版（2026-11-26）は上げない**: X は選んだ人だけが使う追加の方法で、今の利用者の扱いは変わらないためです。推奨: 版を上げず、お知らせで知らせる。代わりの案: 版を上げて全員に再同意を求める。
5. **X のロゴ**: X のブランドの決まりのページ（about.x.com）は自動では読めず、ボタンの細かい決まりは未確認です。推奨: 開発者が X の公式のブランド素材から SVG を入手して渡し、黒のマークをそのまま使う。代わりの案: 実装者が一般に配られている形のパスを使う（公式と同じかを開発者が確かめる）。

そのほか:

- 本番用の X のアプリは、リリースの前に別に作ります（callback は `https://tetraboard.net/api/auth/callback/twitter` と `https://tetraboard.net/api/account/login-providers/callback/twitter`）。
- X の開発者の決まりの「Sign in with X をほかの方法より目立たなくしない」は、3 つのボタンを同じ見た目にすることで満たす見込みです。決まりの本文（developer.x.com）は自動では読めず、未確認です。
- 残高が尽きたときの HTTP の状態、コード交換が止まるか、期限切れのトークンの取り消しの応答は未確認です。開発で確かめ、分かったらこの ADR に確認日と出典を添えて書き直します。
