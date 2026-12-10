# アカウントと認証

Tetra ID（共通認証）へ移す前提で、今の TetraBoard のゲスト、OAuth のログイン、ログイン方法の追加と統合、セッション、管理者の判定、退会、プロフィール、同意の記録を、develop の 691195d8 時点の実装から書き出します。API の一覧は [api.md](api.md)、D1 の表の列は [data.md](data.md)、画面の配置は [screens.md](screens.md) にあります。

## 全体の構成

- 認証は Better Auth 1.7.5 を Worker で動かし、D1 の `APP_DB` に `user`、`account`、`session`、`verification`、`rateLimit` を置きます。`basePath` は `/api/auth`、`baseURL` と `trustedOrigins` は `APP_ORIGIN` だけです。
- Better Auth の API は直接公開しません。Worker が受け付けるのは次の 3 つだけで、ほかの `/api/auth/*` は 404「見つかりません。」です。
  - `POST /api/auth/sign-in/social`（開始）
  - `POST /api/auth/sign-out`（ログアウト）
  - `GET /api/auth/callback/:provider`（`google`、`discord`、`twitter`。`twitter` は X の設定があるときだけ）
- Better Auth の標準機能のうち、メールによるアカウントの自動結合（`accountLinking.enabled: false`）、パスワード、メール確認は使いません。
- Better Auth の D1 アダプターは対話型トランザクションに対応しないため、新規登録の `user` と `account` の作成を差し替えて 1 回の D1 batch にしています。既存 `account` の更新も条件付きに差し替えています。どちらも 1.7.5 の内部に依存します。
- `user.isAnonymous=1` がゲスト、`0` または NULL が登録者です。ゲストも `user` の行を持ち、内部アカウント ID は同じ空間です。
- 内部アカウント ID（`user.id`）、公開参照 UUID（`user.publicProfileId`）、表示用 ID（`user.username`）の 3 つを使い分けます。外部に出すのは後の 2 つだけです。

- **根拠**: `apps/worker/src/adapters/account/auth.ts:142`、`apps/worker/src/routes/accountAuthRoutes.ts:179`、`apps/worker/src/adapters/account/oauthRegistration.ts:73`、`apps/worker/src/routes/accountAuthRoutes.ts:63`、`apps/worker/package.json:53`、`apps/worker/src/db/schema/auth.ts:14`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: Better Auth の内部（`adapter.transaction`、`internalAdapter.updateAccount`、`getOAuthState().serverContext`）を差し替えているので、版を上げると壊れます。Tetra ID では、内部 ID と公開 ID と表示用 ID の分離を保ってください。棋譜や戦績は内部 ID で結び付いています。

## 環境変数と秘密

値は書きません。

| 名前 | 種類 | 用途 |
| --- | --- | --- |
| `APP_ORIGIN` | 変数 | Origin の照合、`baseURL`、コールバック URL、Cookie の `Secure` の有無（`http:` なら付けない） |
| `BETTER_AUTH_SECRET` | 秘密 | セッションの署名、`account.accessToken` の暗号化、退会中の外部 ID の HMAC、ゲスト作成の回数制限キー、`accountSessionRef` の HMAC。ローカル（`http:`）だけ固定の開発用値で代用 |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | 秘密 | Google |
| `DISCORD_CLIENT_ID`、`DISCORD_CLIENT_SECRET` | 秘密 | Discord |
| `X_CLIENT_ID`、`X_CLIENT_SECRET` | 秘密 | X。両方あるときだけ X を有効にする |
| `LOGIN_PROVIDER_LINKING_ENABLED` | 変数 | 文字列 `"false"` でログイン方法の追加を止める。既定は有効 |
| `ADMIN_ACCOUNT_IDS` | 秘密 | 管理者の内部アカウント ID の JSON 配列 |
| `OAUTH_WRITE_DB_ID` | 変数 | D1 の ID。OAuth の新規書き込みの境界（下の「OAuth の書き込みの境界」）の照合に使う |

- ログインの方法は、`clientId` と `clientSecret` の両方があるときだけ「設定あり」とします。設定のない方法の開始は 503「〇〇ログインは準備中です。」を返します。
- X の設定があるときだけ、Worker が HTML の `<head>` に `<meta name="tetraboard-login-providers" content="google twitter discord">` を足します。Web はこれを読んで X のボタンを出します。ETag には `x-login:` を前置し、設定の変更前の HTML を再利用させません。

- **根拠**: `apps/worker/src/adapters/account/auth.ts:24`、`apps/worker/src/adapters/account/authTokens.ts:3`、`apps/worker/src/adapters/account/auth.ts:81`、`apps/worker/src/loginProviderHtml.ts:20`、`apps/web/src/features/account/socialProviders.ts:17`、`apps/worker/src/admin/auth.ts:4`、`apps/worker/wrangler.jsonc:11`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: `BETTER_AUTH_SECRET` を変えると、保存済みのアクセストークンを復号できず、退会時の外部連携の解除ができなくなります。退会中の外部 ID の照合値も変わります。移行では未完了の退会を片付けてから鍵を変えてください。

## ログイン方法（OAuth）

### 共通の流れ

- 開始は `POST /api/auth/sign-in/social`。本文は JSON で `provider`（省略時は `google`）、`consentVersion` または ヘッダー `X-Legal-Consent`、任意の `analytics`、任意の `registration`（終局後の登録の資格）、任意の `destination: "admin"` です。
- `Origin` が `APP_ORIGIN` と一致しないと 403「操作元を確認できません。ページを開き直してください。」。
- 管理画面向け以外は、同意の版が現在の版（`legalVersion`、今は `2026-11-26`）でないと 403「規約と年齢条件を確認してください。」。
- 遷移先はサーバーが固定します。

| 種類 | 既存ユーザー | 新規ユーザー | 失敗時 |
| --- | --- | --- | --- |
| 通常 | `/account` | `/account/setup` | `/login` |
| 管理画面向け | `/admin` | `/admin` | `/login?destination=admin` |
| 退会の再認証 | `/account/deletion` | `/account/deletion` | `/account/deletion` |

- 管理画面向けは Google だけ（それ以外は 400「管理画面にはGoogleでログインしてください。」）。`registration` との併用は 400「管理画面のログインでは対局を引き継げません。」。
- 開始の応答から `state` を取り出し、同意（`oauth_legal_consents`、10 分）、終局後の登録（`registration_oauth_states`）、ゲストの連携（`guest_oauth_flows`、10 分）を `state` に結び付けて保存します。
- callback の後処理は次の順です。ゲストの連携の確定、退会の再認証の記録、同意の保存、終局後の登録の本人の固定、登録完了の計測、最終ログイン日時の記録、失敗のログ。
- 新規ユーザーの作成では `user.name` を空文字、`image` を NULL にします。プロバイダーの名前と画像は保存しません。
- `account` の `refreshToken` と `idToken` は作成時も更新時も NULL にします。`accessToken` は暗号化して保存します（`encryptOAuthTokens`）。
- 新規登録の資格は、開始時の D1 時刻（`startedAt`）と退会中・解除直後の外部 ID の照合（下の「退会と削除」）を満たすときだけ作ります。Google はアクセストークンで userinfo を引き、ID トークンと同じ `sub` か確かめます。
- `session` の作成前に、退会受付済みのアカウントなら作成を拒みます。
- 発行したセッションには、callback のプロバイダー名を `session.loginProvider` に記録します。管理者の判定と最終ログイン日時に使います。

- **根拠**: `apps/worker/src/routes/accountAuthRoutes.ts:87`、`apps/worker/src/routes/accountAuthRoutes.ts:155`、`apps/worker/src/routes/accountAuthRoutes.ts:123`、`apps/worker/src/routes/accountAuthRoutes.ts:58`、`apps/worker/src/adapters/account/auth.ts:104`、`apps/worker/src/adapters/account/auth.ts:172`、`apps/worker/src/adapters/account/oauthRegistration.ts:150`、`apps/worker/src/adapters/privacy/deletionAuthentication.ts:7`、`packages/protocol/src/legalConsent.ts:2`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: プロバイダーの名前と画像を公開プロフィールへ使わない方針は、プライバシーポリシーで約束しています。メールの一致でアカウントを結び付けないことも約束しています。

### プロバイダーごとの設定

| | Google | Discord | X |
| --- | --- | --- | --- |
| 内部名 | `google` | `discord` | `twitter` |
| スコープ | `openid email profile`（既定を無効化） | `identify email`（既定を無効化） | `tweet.read users.read`（既定を無効化。`offline.access` と `users.email` は求めない） |
| その他 | `accessType: "online"` | | `GET https://api.x.com/2/users/me` を 1 回だけ呼ぶ |
| 本人の ID | ID トークンの `sub` | `id` | `data.id`（数字だけ） |
| メール | 取得して `user.email` に保存 | 取得して保存。取れないと `email_not_found` で失敗 | 取得しない。`{X の ID}@twitter.placeholder.invalid`、`emailVerified=0` |
| 保存する項目 | `account.accountId`、暗号化した `accessToken`、`accessTokenExpiresAt`、`scope`、`user.email`、`user.emailVerified` | 同左 | 同左（メールは仮） |
| 保存しない項目 | 名前、画像、リフレッシュトークン、ID トークン | 同左 | 名前、ユーザー名、画像 |

- コールバック URL は 2 系統です。プロバイダーの管理画面に両方を登録します。

| 用途 | パス |
| --- | --- |
| ログイン、新規登録、ゲストの連携、終局後の登録、退会の再認証（元の方法） | `/api/auth/callback/{google,discord,twitter}` |
| ログイン方法の追加、退会の追加側の再認可 | `/api/account/login-providers/callback/{google,discord,twitter}` |

- オリジンはローカル `http://localhost:5173`、開発 `https://tetraboard-dev.chaossi-lab.workers.dev`、本番 `https://tetraboard.net` です。
- 退会の再認証は Google に `prompt=select_account` と `max_age=0`、Discord に `prompt=consent` を付けます。X には付けません。
- ログイン方法の追加は Google に `prompt=select_account` と `nonce`、Discord に `prompt=consent` と PKCE（S256、固定版のアダプターが送らないため URL に足す）を付けます。
- 外部への HTTP は 10 秒で打ち切ります。

- **根拠**: `apps/worker/src/adapters/account/auth.ts:62`、`apps/worker/src/adapters/account/twitterOAuth.ts:10`、`apps/worker/src/adapters/account/providerAccessIdentity.ts:5`、`apps/worker/src/adapters/account/loginProviderOAuth.ts:28`、`apps/worker/src/adapters/privacy/deletionAuthentication.ts:12`、`docs/runbooks/deploy.md:306`、`docs/adr/0022-x-login.md:27`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: X の内部名は Better Auth に合わせた `twitter` で、D1 の部分一意索引、トリガー、SQL の定数、`scripts/ci` の点検に入っています。X が使えないとき、X だけで登録した人はログインできません。X は 1 回の認可ごとに有料の API を呼びます（ADR 0022）。

### 失敗時の案内

ログイン画面（`/login?error=...`）の文言です。

| 条件 | 文言 |
| --- | --- |
| `email_not_found` | Discordからメールアドレスを取得できませんでした。メールを設定したDiscordアカウントか、Googleで続けてください。 |
| `account_not_linked` | このメールアドレスは別の方法で登録されています。最初に登録した方法でログインしてください。アカウントの自動連携は行いません。 |
| `state_mismatch` | ログインの途中でこのサイトのデータが消えたため、完了できませんでした。Braveをお使いの場合は、Shieldsの「このサイトを閉じたら忘れる」をオフにしてから、もう一度お試しください。ログイン先の画面で時間がかかった場合も、もう一度お試しください。 |
| `unable_to_get_user_info` で、同じタブで 10 分以内に X を開始していた | Xから本人の情報を受け取れませんでした。時間をおいてもう一度お試しください。GoogleまたはDiscordを連携済みの場合は、そちらでもログインできます。 |
| `guest_room_link_expired` ほかそれ以外 | ログインを完了できませんでした。キャンセルした場合も、もう一度お試しいただけます。 |
| セッションの喪失を確かめて移動した | ログイン状態が失われました。もう一度ログインしてください。 |

- X を開始したことは `sessionStorage` の `tetraboard:x-sign-in`（時刻）で覚えます。
- 開始の応答の URL が選んだプロバイダーの認可画面（Google は `https://accounts.google.com`、Discord は `https://discord.com`、X は `https://x.com/i/oauth2/authorize`）でなければ「〇〇ログインを開始できませんでした。」にします。開始の要求は 10 秒で打ち切ります。
- callback の失敗は Worker のログに、プロバイダー、エラーコード（英数字と `_` の 64 文字まで。ほかは `unknown`）、戻り先のパス、計測・state・ゲストの Cookie の有無だけを残します。

- **根拠**: `apps/web/src/features/account/AccountPages.tsx:116`、`apps/web/src/features/account/AccountPages.tsx:151`、`apps/web/src/features/account/socialProviders.ts:31`、`apps/web/src/features/account/useSocialSignIn.ts:87`、`apps/worker/src/routes/oauthCallbackFailure.ts:13`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: `guest_room_link_expired` には専用の文言がなく、一般の文言になります（見直し候補）。

## セッション

### 登録者のセッション

- Cookie 名は `tetraboard-2026.session_token`、`https:` では `__Secure-tetraboard-2026.session_token` です（`cookiePrefix: "tetraboard-2026"`、`useSecureCookies`）。
- 期限と延長は Better Auth の既定です。有効期間 7 日、更新間隔 1 日。更新時期を過ぎたセッションで認証を使う API を呼ぶと、D1 の期限と Cookie を延ばします。期限切れは延ばしません。Cookie のキャッシュは使いません。
- Cookie の属性（`HttpOnly`、`SameSite=Lax`、`Path=/`）は Better Auth の既定です（属性の細部は未確認）。Worker がこの Cookie を消すときは `Max-Age=0; Path=/; HttpOnly; SameSite=Lax` と `Secure` を付けます。
- `session` の行には Better Auth の既定で `ipAddress` と `userAgent` も入ります（IP をどのヘッダーから取るかは未確認）。TetraBoard は `loginProvider` を足しています。
- 延長の Cookie は、リクエストごとに集めて最後の応答にまとめて付けます。応答が同じ名前の Cookie を明示しているときはそちらを優先します。
- 次の API は本人確認で延長しません（`refresh: false`）: ログイン方法の一覧、追加の開始、追加の callback。
- 本人の取得では毎回 D1 の `user` を読み直し、`isAnonymous=0` で退会受付前の人だけを本人とします。
- 登録者の Cookie があるのに無効なときは、ゲストへ切り替えず未ログインとします。ゲストの作成も 401「ログイン状態を確認してください。」で断ります。
- 登録者として本人を確かめると、同じブラウザーのゲストのセッションを「登録済み」（`guest_sessions.registered_at_ms`）にし、以後ゲストとしては使えなくします。
- 本人が自分のほかのセッションを切る機能はありません。
- 期限切れの `session` と `verification` は毎時の定期処理で消します。

- **根拠**: `apps/worker/src/adapters/account/auth.ts:153`、`apps/worker/src/adapters/account/auth.ts:39`、`apps/worker/src/adapters/account/auth.ts:209`、`apps/worker/src/adapters/account/auth.ts:226`、`apps/worker/src/routes/loginProviderRoutes.ts:48`、`apps/worker/src/flows/guestRegistration/cancelAccount.ts:39`、`apps/worker/src/scheduledMaintenance.ts:101`、`apps/worker/node_modules/better-auth/dist/context/create-context.mjs:147`、`README.md:349`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: 期限の比較は、旧形式のミリ秒と今の ISO 文字列の両方を扱う式（`sessionExpiryMsSql`）を使う所と、文字列で比べる所が混ざっています（見直し候補）。

### 本人の確認 API

- `GET /api/account/session` は `{ user: AccountProfile | null }` を返します。Origin は確かめません。`Cache-Control: no-store`。
- 登録者には `X-Supporter-Viewer-Ref`、ゲストには `X-Room-Entry-Session-Ref` を付けます。どちらも `BETTER_AUTH_SECRET` による HMAC（`{用途}:v1:{内部 ID}:{セッション ID またはゲストの資格のハッシュ}`）の先頭 22 文字で、サポーター表示と入室の同一セッションの照合に使います。
- `AccountProfile` は `profileId`、`name`、`username`、`avatarUrl`、`avatarPresetId`、`profileCompleted`、登録者なら `profileMessage` と `favoriteGames`、ゲストなら `isGuest: true` と `nameCustomized` です。
- Web の確認は 10 秒で打ち切り、通信失敗、タイムアウト、503 を未ログインとみなしません。画面に戻ったときの確認は、前回から 60 秒以上たっているときだけです。ほかのタブでのログイン、ログアウト、切り替えは `BroadcastChannel("tetraboard:account-session")` で知らせます。詳しくは `docs/specs/refresh-on-return.md` と [screens.md](screens.md) にあります。

- **根拠**: `apps/worker/src/routes/accountRoutes.ts:47`、`apps/worker/src/adapters/account/authTokens.ts:20`、`packages/protocol/src/accounts.ts:18`、`apps/web/src/features/account/AccountSession.tsx:53`、`apps/web/src/features/account/AccountSession.tsx:638`、`docs/specs/refresh-on-return.md:26`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: 認証障害を未ログインとして扱わないこと、別の本人に変わったら前の本人の値をすぐ外すことは、仕様で決めています。

### ログアウト

- `POST /api/auth/sign-out`。Origin の照合があります。
- ゲストは 403「ゲストはログアウトできません。」。
- 登録者は、ランダムマッチの待機をすべて抜け、参加中の進行中の大会の待機を取り消してから、Better Auth のログアウトを呼びます。成功したら同じブラウザーのゲストの資格（`guest_sessions` と `guest_oauth_flows`）も消し、ゲストの Cookie を `Max-Age=0` にします。

- **根拠**: `apps/worker/src/routes/accountAuthRoutes.ts:170`、`apps/worker/src/flows/accountSignOut.ts:4`、`apps/worker/src/routes/guestSession.ts:69`
- **区分**: Tetra 共通候補（認証）。待機の解除は TetraBoard 固有
- **引き継ぎの注意**: ログアウトの前に、ゲームの待機を解除する処理を共通認証から呼べるようにする必要があります。

### CSRF と同一 Origin

- 状態を変える API は、`Origin` ヘッダーが `APP_ORIGIN` と一致することを各ルートで確かめます。対象は、ログインの開始、ログアウト、ゲストの作成と名前の変更、`/api/account/*` の書き込み、ログイン方法の追加の開始、ゲストの引き継ぎ、終局後の登録（GET 以外）、同意、退会の各操作です。
- OAuth の `state` は Better Auth が発行し、`tetraboard-2026.state`（`https:` は `__Secure-` 付き）の Cookie で照合します（Cookie の属性は Better Auth の既定。未確認）。
- ログイン方法の追加は、別に一回限りの照合 Cookie を使います（下の「ログイン方法の追加」）。
- Better Auth の回数制限は、ローカル以外で有効、保存先は D1 の `rateLimit` です（規則は Better Auth の既定。値は未確認）。

- **根拠**: `apps/worker/src/routes/accountAuthRoutes.ts:191`、`apps/worker/src/routes/accountRoutes.ts:69`、`apps/worker/src/routes/guestRoutes.ts:47`、`apps/worker/src/routes/registrationRoutes.ts:29`、`apps/worker/src/routes/oauthCallbackFailure.ts:31`、`apps/worker/src/adapters/account/auth.ts:159`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: 特になし

### Cookie と端末内の保存

| 名前 | 場所 | 中身 | 期限 |
| --- | --- | --- | --- |
| `tetraboard-2026.session_token`（`__Secure-`） | Cookie | 登録者のセッション | 7 日（使う間は 1 日ごとに延長） |
| `tetraboard-2026.state`（`__Secure-`） | Cookie | OAuth の state の照合 | Better Auth の既定（未確認） |
| `tetraboard-2026.guest` | Cookie（`HttpOnly; SameSite=Lax; Path=/`、`https:` で `Secure`） | ゲストの資格。16 進 64 文字。D1 には SHA-256 だけ保存 | 180 日（使うたびに延長） |
| `__Host-tetraboard-2026.provider-link.{手続き ID}`（`http:` では `__Host-` なし） | Cookie（`HttpOnly; SameSite=Lax; Path=/`） | ログイン方法の追加の照合値。D1 には SHA-256 だけ保存 | 10 分 |
| `tetraboard-2026.deletion-flow` | Cookie（`HttpOnly; SameSite=Lax; Path=/`） | 退会の手続き ID | 24 時間 |
| `tetraboard-2026.deletion-challenge` | Cookie（同上） | 退会の再認証 ID | 10 分 |
| `tetraboard:registration-return` | sessionStorage | ログイン後の戻り先 | タブ |
| `tetraboard:guest-registration` | sessionStorage | 終局後の登録の資格 | タブ |
| `tetraboard:login-provider-link` | sessionStorage | 追加連携の手続き ID | タブ |
| `tetraboard:registration-analytics` | sessionStorage | 登録導線の計測 | タブ |
| `tetraboard:x-sign-in` | sessionStorage | X の開始時刻 | 10 分として扱う |
| `tetraboard:deletion-receipt` | sessionStorage | 退会の受付票 | タブ |
| `tetraboard:guest-name` | localStorage | ゲスト名の初期値 | なし |

- ゲストの初回作成は `navigator.locks`（`tetraboard:guest-account`）で同じブラウザーの別タブと直列にします。

- **根拠**: `apps/worker/src/routes/guestSession.ts:8`、`apps/worker/src/routes/guestSession.ts:23`、`apps/worker/src/routes/loginProviderRoutes.ts:73`、`apps/worker/src/adapters/privacy/deletionCookies.ts:1`、`apps/worker/src/routes/deletionRoutes.ts:66`、`apps/web/src/features/account/registrationReturn.ts:18`、`apps/web/src/features/account/guestRegistration.ts:16`、`apps/web/src/features/account/loginProviders.ts:95`、`apps/web/src/features/privacy/DeletionPage.tsx:13`、`apps/web/src/shared/guestName.ts:3`、`apps/web/src/features/account/guestAccount.ts:56`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: Cookie 名の接頭辞 `tetraboard-2026` は Tetra ID では変わる見込みです。切り替えの日に全員がログアウトされ、ゲストの Cookie を引き継げないとゲストは復旧できません（ゲストは Cookie 以外に復旧手段がありません）。

## ゲストアカウント

### 作成

- `POST /api/account/guest`。本文は JSON（4096 バイトまで）で `name`（必須）、任意の `avatarPresetId`。
- 条件: `Origin` の一致と `X-Legal-Consent` が現在の版。違えば 403「規約と年齢条件を確認してください。」。
- `profileMessage` か `favoriteGames` を送ると 403「ひとこと・お気に入りゲームの設定には{方法}との連携が必要です。」。`username`、`avatarAction`、`avatar` を送ると 403「画像アップロードとID変更には{方法}との連携が必要です。」。{方法} は X の設定があれば「Google、XまたはDiscord」、なければ「GoogleまたはDiscord」。
- 名前が不正なら 400「名前は1〜10文字で入力してください。」。アイコンが不正なら 400「アイコンの指定が正しくありません。」。
- すでに本人がいる場合は作りません。名前未設定のゲストなら名前とアイコンを保存して返し、それ以外は今のプロフィールを返します。
- 回数制限: 接続元 IP（`CF-Connecting-IP`）を `BETTER_AUTH_SECRET` と合わせた SHA-256 をキーに、1 分 20 回まで。超えると 429「作成が多すぎます。1分ほど待ってください。」。
- 作成は 1 回の D1 batch で、`user`（`isAnonymous=1`、`profileCompleted=1`、`email={内部 ID}@guest.invalid`、`emailVerified=0`）、`guest_sessions`（資格のハッシュ、期限）、`legal_consents`（現在の版）を同時に入れます。
- 失敗は 503「ゲスト情報を保存できませんでした。再試行してください。」。
- 作成の契機は、全 6 ゲームのルームの作成、公開一覧・招待・観戦からの参加、大会のエントリーの確定時だけです（README の「ゲストアカウントの確定仕様」）。

- **根拠**: `apps/worker/src/routes/guestRoutes.ts:46`、`apps/worker/src/routes/guestRoutes.ts:135`、`apps/worker/src/routes/guestRoutes.ts:145`、`apps/worker/src/adapters/account/guestAccounts.ts:10`、`packages/contexts/account/src/use-cases/guestAccounts.ts:32`、`README.md:325`
- **区分**: Tetra 共通候補（認証）。作成の契機は TetraBoard 固有
- **引き継ぎの注意**: 同意の記録とゲストの作成を同じ書き込みで確定することを保ってください。

### 識別子

- 内部アカウント ID と公開参照 UUID は、それぞれ `crypto.randomUUID()`。
- 表示用 ID は `guest_` と、別の UUID からハイフンを除いた先頭 14 文字です。重複したら 5 回まで作り直します。登録者の ID と同じ一意索引（`LOWER(username)`）に入ります。
- 自動名は `ゲスト` と 5 桁の数字（乱数を 100000 で割った余り）です。ただし今の作成 API は名前を必須にしているので、新しいゲストは常に「名前設定済み」（`guestNameCustomized=1`）になります。
- 表示用 ID はログインや復旧の資格にしません。

- **根拠**: `packages/contexts/account/src/use-cases/guestAccounts.ts:40`、`packages/contexts/account/src/domain/guestUsernames.ts:1`、`apps/worker/migrations/0058_baseline.sql:730`、`apps/worker/src/routes/guestRoutes.ts:55`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: 自動名の経路は今の API では使われていません（見直し候補）。

### 名前とアイコンの変更

- `PATCH /api/account/guest/name`。`Origin` の照合。ゲストでなければ 401「ゲストとして参加してください。」。
- 変えられるのは名前（1〜10 文字）とプリセットのアイコンだけです。画像、ID、ひとこと、お気に入りを送ると 403「画像アップロード・ID変更・ひとこと・お気に入りゲームの設定には{方法}との連携が必要です。」。
- 保存時のアイコンが読んだ時と違えば 409「設定状態が変わりました。ページを開き直してください。」（楽観的な排他）。
- 入室の時、ゲストは `guestNameCustomized=1` でないと `profile_required` で断られます。

- **根拠**: `apps/worker/src/routes/guestRoutes.ts:95`、`apps/worker/src/adapters/account/guestAccounts.ts:42`、`apps/worker/src/flows/accountSeats/entryProfile.ts:22`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 特になし

### 期限と失効

- 資格は「最終利用から 180 日」です。本人を確かめるたびに D1 の期限と Cookie の `Max-Age` を 180 日に延ばします。
- 本人とみなす条件: 資格のハッシュが一致、期限内、`registered_at_ms` が NULL、`isAnonymous=1`、退会受付前、統合済みでない。
- Cookie の削除、期限切れ、別のブラウザーではゲストを復旧できません。期限切れの `guest_sessions` は毎時消します。アカウントと記録の自動削除はしません。

- **根拠**: `packages/contexts/account/src/use-cases/guestAccounts.ts:4`、`apps/worker/src/adapters/account/guestIdentity.ts:8`、`apps/worker/src/routes/guestSession.ts:26`、`apps/worker/src/scheduledMaintenance.ts:109`、`README.md:332`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: ゲストのアカウント行は期限切れ後も残ります。棋譜や戦績はこの内部 ID を指します。

## ログイン方法の追加（アカウント設定）

- 画面は `/account/settings`。仕様は `docs/specs/account-settings.md`、判断は ADR 0021 にあります。
- `GET /api/account/login-providers` は連携済みの方法の一覧（`google`、`twitter`、`discord` の順）と `profileId` を返します。ヘッダー `X-Account-Profile-Id`（公開参照 UUID、または `none`）がセッションの本人と一致しないと 401。
- 初回設定が未完了なら 409 `profile_setup_required`、ゲストの引き継ぎ確認が残っていれば 409 `guest_merge_pending`。
- `POST /api/account/login-providers/link` の本文は `{ provider, profileId }` のちょうど 2 項目です。
  - 停止中（`LOGIN_PROVIDER_LINKING_ENABLED="false"`）は 503「ログイン方法を追加できません。」。
  - X の設定がなければ 503「Xログインは準備中です。」。
  - 連携済みなら `{ status: "already_linked" }`。
  - 本人ごとに 10 分で 5 回まで。超えると 503「時間をおいてもう一度お試しください。」。
  - 成功すると `{ status: "redirect", url, attemptId }`。
- 元の方法（`account.addedLoginProvider=0` の 1 件）の本人確認はしません。例外として、`ADMIN_ACCOUNT_IDS` のアカウントが Google を追加するときだけ、先に元の方法で認可し、外部 ID が一致したら Google へ進めます。
- 手続き（`login_provider_links`）は本人とセッションに結び付き、開始から 10 分（D1 の時刻）で切れます。`state` はハッシュだけ保存して一回で消費し、照合 Cookie と突き合わせます。
- 追加先が Google か Discord なら確認済みのメールが必要です（X は不要）。Google は `nonce` 付きの ID トークンとアクセストークンの userinfo で同じ `sub` か確かめます。
- callback は `/account?linkResult={結果}&linkAttempt={手続き ID}` へ 303 で戻します。

| 結果 | 文言 |
| --- | --- |
| `linked` | ログイン方法を追加しました。 |
| `already_linked` | このログイン方法はすでに連携済みです。 |
| `in_use` | このログイン方法は別の TetraBoard アカウントで使われています。現在のアカウントには、これまでの方法でログインできます。 |
| `cancelled` | 連携をキャンセルしました。 |
| `restart` | 手続きを最初からやり直してください。 |
| `unavailable` | 連携の結果を確認できませんでした。ログイン方法を再読み込みしてください。 |

- 追加した資格は `account.addedLoginProvider=1` で保存します。1 アカウントに同じプロバイダーは 1 件までで、連携の解除はありません。

- **根拠**: `apps/worker/src/routes/loginProviderRoutes.ts:104`、`apps/worker/src/routes/loginProviderRoutes.ts:113`、`apps/worker/src/routes/loginProviderRoutes.ts:185`、`apps/worker/src/adapters/account/loginProviderLinks.ts:99`、`apps/worker/src/adapters/account/loginProviderLinks.ts:181`、`apps/worker/src/adapters/account/providerAuthorizationClock.ts:2`、`apps/web/src/features/account/loginProviders.ts:12`、`docs/adr/0021-link-login-method-without-reauth.md:52`、`docs/specs/account-settings.md:38`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: 本人確認を省いたことで、盗まれたセッションから別の方法を足される危険を開発者が受け入れています（ADR 0021）。連携の解除と、ほかのセッションを切る機能がないので、問い合わせで運営が対応します。

## ゲストの連携と統合

ゲストのブラウザーで OAuth を始めると、ゲストの連携として扱います（管理画面向けを除く）。

- 開始の条件: 登録者の Cookie がないこと。ゲストが席、大会の待機、ランダムマッチの待機を持っていたら 409「参加中のルームを退室し、大会・ランダムマッチの待機を取り消してから連携してください。」（終局後の結果からの連携で、検証済みの同じ席を保持している場合を除く）。この制限は、ゲストが普通にログインする場合にもかかります。
- `guest_oauth_flows` に state、ゲストの内部 ID、ゲストの資格のハッシュ、プロバイダー、開始時刻、期限（10 分）を保存します。
- callback で同じゲストの資格と state を確かめ、ログインした先を固定します。確定後の確認の期限は 1 時間です。state が合わなければゲストの資格を「登録済み」にするだけです。

### 新規連携（昇格）

- 対象: 先のアカウントが初回設定前で、連携の開始後に作られた場合。
- ゲストの行を登録者に変えます（`isAnonymous=0`、`profileCompleted=0`、`guestRegisteredAt`、メールと `emailVerified` は新しく作った仮の行から移す）。プロバイダーの資格とセッションをゲストの内部 ID へ移し、仮の行を消します。
- ゲストの内部 ID、公開参照 UUID、表示用 ID、名前、アイコン、記録を保ちます。初回設定（`/account/setup`）へ進み、引き継いだ表示用 ID を初期値にします。
- 昇格に失敗したら `/account?guestMerge=1` で確認画面から再試行します。

### 既存アカウントへの統合

- 対象: 先が既存の登録者の場合。`/account?guestMerge=1` へ戻し、「引き継ぐ」（`POST /api/account/guest-merge`）か「引き継がずにログインする」（`DELETE`）を選ばせます。`GET` は `{ pending: { guestName, isNewTarget?, roomRegistrationId? } | null }`。
- 統合では、記録、棋譜、戦績、バッジ、大会、公開チャットと掲示板の通報、通知、フィードバック、退会の索引を統合先へ移し、`guest_account_merges` に対応を残します。プロフィールは統合先を優先します。
- 断る条件: ランダムマッチの待機中、統合先が席を持つ、同じ大会に両方がエントリー、同じ対局に両方が参加、同じルームの複数の席。失敗は 409。ほかの失敗は 409 か 503「引き継ぎできませんでした。同じ対局・大会への重複参加や参加中のルームを確認してください。」。
- 統合後はゲストの資格、セッション、手続きを消し、ゲストの名前と表示用 ID を空にします。以後、ゲストの内部 ID で引いた公開プロフィールは統合先を表示します。
- 「引き継がずにログインする」やログアウトでは、ゲストの資格を失効させます。未統合のアカウントと記録は消しません。

- **根拠**: `apps/worker/src/routes/accountAuthRoutes.ts:113`、`packages/contexts/account/src/use-cases/guestLink.ts:6`、`packages/contexts/account/src/use-cases/guestLink.ts:69`、`packages/contexts/account/src/use-cases/guestLink.ts:110`、`apps/worker/src/routes/guestLinkOAuth.ts:5`、`apps/worker/src/routes/guestLinkRoutes.ts:31`、`apps/worker/src/flows/guestRegistration/guestLink.ts:120`、`apps/worker/src/adapters/account/guestLinkWrites.ts:45`、`apps/worker/src/adapters/account/guestLinkWrites.ts:98`、`apps/worker/src/adapters/account/guestLinkFences.ts:31`、`README.md:335`
- **区分**: TetraBoard 固有（ゲームの記録の移し替え）。ゲストから登録者への昇格の仕組みは Tetra 共通候補（認証）
- **引き継ぎの注意**: 昇格は「ゲストの内部 ID を残し、外部の資格を移す」方式です。Tetra ID でもゲームの記録を内部 ID で結び付けたままにするなら、同じ方向（ゲスト側の ID を残す）が必要です。統合では、移し替える表が TetraBoard のほぼ全域に及びます。

## 終局後の登録と対局の引き継ぎ

全体が終局した局にゲスト参加した本人が、結果から登録・ログインする流れです。2 種類あります。席の保持とルームの扱いは [realtime.md](realtime.md)、棋譜の保存は [games.md](games.md) にあります。

- 開始: `POST /api/rooms/{5 桁}/registration`。`Authorization: Bearer {参加資格}`、本文に登録の秘密、新しい参加資格、ルームの世代、局 ID、`linkGuest`。
  - `linkGuest` あり: ゲストアカウントを持つ本人の連携。全記録を引き継ぎます。
  - `linkGuest` なし: アカウントを持たない旧ゲストの互換の流れ。今回の 1 局だけを引き継ぎます。
- 状態: `GET /api/registrations/{id}`、完了 `POST .../complete`、中止 `POST .../cancel`（`{ signOut?: boolean }`）。いずれも `Authorization: Bearer {登録の秘密}` で、D1 にはハッシュだけを保存します。
- 期限: 席の特別な保持は最初の開始から 10 分、局の引き継ぎの受付は 1 時間です。
- OAuth の callback で本人とセッションを固定し、プロフィールと同意（`legal_consents` が現在の版）がそろったら、同じ席をアカウント参加に切り替えます。
- 中止で `signOut: true` なら、この手続きで認証したセッションだけの Cookie を消します。
- 引き継ぎの受付は `match_claims` の状態（`pending`、`applied`、`retired`、`rejected`）で管理します。保存済みの棋譜で、その参加者が人間、アカウント未設定、途中退場していない、同じアカウントが同じ局のほかの席にいないことを確かめます。保存待ちの受付は毎時の処理で再試行します。
- 引き継ぎできない局は 409「この対局は引き継げません。」。ほかの失敗は 503「登録の引き継ぎを完了できませんでした。もう一度お試しください。」。

- **根拠**: `apps/worker/src/routes/registrationRoutes.ts:48`、`apps/worker/src/flows/guestRegistration/startAccount.ts:11`、`apps/worker/src/adapters/account/registrationTypes.ts:4`、`apps/worker/src/flows/guestRegistration/account.ts:95`、`apps/worker/src/flows/guestRegistration/completeAccount.ts:18`、`apps/worker/src/flows/guestRegistration/cancelAccount.ts:10`、`packages/contexts/record/src/use-cases/matchClaims.ts:10`、`packages/contexts/account/src/domain/registrationStatus.ts:19`、`README.md:394`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: OAuth の開始の本文で `registration` を受け、state に結び付けています。Tetra ID でも、開始時に任意の手続きを state に結び付け、callback 後にアプリへ本人とセッションを渡す仕組みが必要です。

## 管理者の判定

- Cloudflare Access は使っていません。`ADMIN_ACCOUNT_IDS`（内部アカウント ID の JSON 配列、1〜32 件、各 200 文字まで）に含まれ、かつ今のセッションが Google でログインしたもの（`session.loginProvider='google'`）だけを管理者とします。追加した Google でのログインも含みます。
- 設定がない、空、不正なら 503「管理者の設定がありません。」。未ログインは 401、対象外は 403「管理画面を利用する権限がありません。」、Google 以外のセッションは 403 `google_reauth_required`「管理画面にはGoogleでログインしてください。」。
- `/admin` の HTML とアセットも Worker が判定し、401 は `/login?destination=admin`、Google の再ログインが要るときは `/login?destination=admin&reauth=google` へ 302 で送ります。応答は `no-store` と `X-Robots-Tag: noindex, nofollow`。
- 管理画面の機能は [admin-analytics.md](admin-analytics.md) にあります。

- **根拠**: `apps/worker/src/admin/auth.ts:4`、`apps/worker/src/admin/auth.ts:24`、`apps/worker/src/worker.ts:123`、`packages/protocol/src/admin.ts:5`、`docs/development.md:1424`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: ADR 0005 は Cloudflare Access への切り替えを決めていますが、実装されていません（食い違い）。

## 最終ログイン日時

- Google、X、Discord の callback が `/account`、`/account/setup`、`/account?guestMerge=1`、`/admin`（Google のみ）へ 302 で戻し、発行したセッションの Cookie が応答に残っているときだけ、元の登録方法の `account.last_login_at_ms` をセッションの作成時刻に更新します（より新しい値だけ）。
- 閲覧、延長、ゲスト、追加連携、退会の再認証では更新しません。記録に失敗してもログインを続けます。管理者だけが見ます。

- **根拠**: `apps/worker/src/routes/recordOAuthLastLogin.ts:5`、`apps/worker/src/adapters/account/lastLogin.ts:18`、`docs/specs/privacy.md:53`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: プライバシーポリシーで「最新 1 件だけ、管理者だけが参照、退会で削除」と約束しています。

## 退会と削除

画面は `/account/deletion`、仕様は `docs/specs/privacy.md` の「アカウント削除」です。削除の対象の全体は [data.md](data.md) にあります。

- 再認証の開始 `POST /api/account/deletion/reauth`: 最初の登録に使った方法（`addedLoginProvider=0`）で、Better Auth のログインを `/account/deletion` に戻す形で始めます。手続き Cookie（24 時間）と再認証 Cookie（10 分）を付けます。1 分に 5 回まで（429「1分ほど待ってください。」）。手続きの本人が違えば 409「削除するアカウントと異なるか、手続きの期限が切れています。…」。
- 再認証の確認: callback で発行したセッションが同じ本人で、再認証の開始より後に作られたことを確かめます。
- 追加した方法の再認可 `POST /api/account/deletion/reauth-provider`: 追加した方法の保存済みトークンが無効、残り時間が足りない、未保存のときに、`/api/account/login-providers/callback/*` を `state` 接頭辞 `deletion.` で使います。
- 確認 `GET /api/account/deletion/confirmation` は `{ verified, seated, additionalProvider? }`。席を持つ間は確定できません（409「退室してから再認証してください。」）。
- 確定 `POST /api/account/deletion/confirm`（本文 `{ confirm: true }`）は 202 `{ receipt, status: "processing" }`。受付票は UUID を 2 つつなげた 72 文字で、D1 にはハッシュだけ保存します。登録者のセッション、手続き、再認証の Cookie を消します。
- 状況 `POST /api/account/deletion/status`（本文 `{ receipt }`）は、セッションなしで状況だけを返します。
- 受付は 1 回の D1 batch です。`deleted_accounts` に入れ、全セッションを消し、名前を「退会したプレイヤー」、表示用 ID・画像・公開参照 UUID を NULL、`profileCompleted=0` にし、保存済みのアクセストークンを解除の台帳（`deletion_revocations`）に写し、待機と保留中のレート変動を消し、大会のエントリーに削除の印を付けます。解除資格を厳密に確かめた受付では、同じ batch でプロバイダーの資格を消し、メールを `deleted-{乱数}@tetraboard.invalid` に置き換えます（それ以外の場合に消す時点は未確認）。
- 外部の解除: Google `https://oauth2.googleapis.com/revoke`、Discord `https://discord.com/api/oauth2/token/revoke`（Basic 認証）、X `https://api.x.com/2/oauth2/revoke`（Basic 認証）。全部の解除を確かめるまで退会は「処理中」で、失敗は毎時再試行します。
- 解除が終わるまで、その外部 ID（`BETTER_AUTH_SECRET` の HMAC）での新規登録と追加連携を止めます。解除後も、解除より前に始めた認可は使わせません。
- 同じ方法で再登録しても新しいアカウントになります。
- サポーターの退会は課金の停止と返金を含みます（[premium-puzzle-settings.md](premium-puzzle-settings.md)）。

- **根拠**: `apps/worker/src/routes/deletionRoutes.ts:32`、`apps/worker/src/routes/deletionRoutes.ts:107`、`apps/worker/src/routes/deletionRoutes.ts:156`、`packages/contexts/privacy/src/domain/deletion.ts:1`、`packages/contexts/privacy/src/domain/identity.ts:1`、`apps/worker/src/flows/accountPurge/requestDeletion.ts:20`、`apps/worker/src/adapters/privacy/deletionRequest.ts:84`、`apps/worker/src/adapters/account/deletionWrites.ts:3`、`apps/worker/src/adapters/privacy/revokeProviderToken.ts:11`、`apps/worker/src/adapters/account/providerDeletionHold.ts:6`、`docs/specs/privacy.md:41`
- **区分**: Tetra 共通候補（認証）。記録の匿名化は TetraBoard 固有
- **引き継ぎの注意**: Tetra ID で退会を受けるなら、各アプリの記録の匿名化と外部の解除の完了を待つ仕組みが要ります。今の受付票の状況確認はセッションなしで動きます。

## OAuth の書き込みの境界

- D1 の `oauth_write_boundary`（`preparing`、`open`、`restoring`）で、新規登録と追加連携の書き込みを開けるかを決めます。`open` で、`database_id` が `OAUTH_WRITE_DB_ID` と一致し、開いた時刻より後に始めた認可だけが新しい資格を作れます。
- D1 を復元したり、別の DB からコピーしたりしたときに、退会で解除済みの資格が生き返るのを防ぐためです。開け閉めは `scripts/ci/oauthBoundary.ts` で運用者が行います（[operations.md](operations.md)）。

- **根拠**: `apps/worker/src/adapters/account/oauthWriteBoundary.ts:9`、`scripts/ci/oauthBoundary.ts:1`、`scripts/ci/oauthBoundaryConfig.ts:9`、`docs/runbooks/deploy.md:268`
- **区分**: Tetra 共通候補（認証、運営）
- **引き継ぎの注意**: 退会の外部解除と復元の安全を、D1 の時刻と状態で守る複雑な仕組みです。Tetra ID で作り直すときは、同じ守り（解除後の再登録の順序、復元時の再適用）を別の形で持つか判断が要ります。

## プロフィール

### 項目と制限

| 項目 | 制限 | ゲスト |
| --- | --- | --- |
| 名前 | 前後の空白を除き、見た目の文字単位で 1〜10 文字。重複可 | 変更できる |
| 表示用 ID | 前後の空白と先頭の `@` を除き、小文字に統一。`[a-z0-9_]{3,20}`。大小を区別せず一意（409「このIDはすでに使われています。」） | 自動発行。変更できない |
| アイコン | アップロード画像、プリセット 6 種、自動 | プリセットだけ |
| ひとこと | 改行なし、前後の空白を除いて 30 文字まで | 設定できない |
| お気に入りゲーム | 全 6 ゲームから重複なしで 3 つまで。共通のゲーム順に並べ替えて保存 | 設定できない |

- 初回設定 `POST /api/account/setup` とプロフィール編集 `PATCH /api/account/profile` は multipart（1 MiB + 8 KiB まで）。項目は `name`、`username`、`avatarAction`（`keep`、`replace`、`remove`、`preset`）、`avatarPresetId`、`avatar`、`profileMessage`、`favoriteGames`（JSON）、初回設定は `consentVersion` が必須。
- 省略した `profileMessage`、`favoriteGames` は今の値を保ち、空文字や空配列は削除です。
- 楽観的な排他: `profileCompleted` とアイコン（`avatarKey`、`avatarPresetId`）が読んだときと同じでないと 409「設定が更新されています。ページを開き直してください。」。
- `/api/account/*` の書き込みは、本人ごとに 1 分 20 回まで（429「変更が多すぎます。1分ほど待ってください。」）。
- 初回設定が未完了の登録者は、ほかの画面を開いても `/account/setup` へ誘導されます。公開参照 UUID は初回設定かゲストの連携の時に発行します。

- **根拠**: `packages/protocol/src/accounts.ts:6`、`packages/protocol/src/profileDetails.ts:6`、`apps/worker/src/routes/accountRoutes.ts:75`、`apps/worker/src/routes/accountRoutes.ts:87`、`apps/worker/src/routes/accountProfileInput.ts:29`、`apps/worker/src/adapters/account/profileWrites.ts:44`、`README.md:358`
- **区分**: Tetra 共通候補（認証、UI）。お気に入りゲームは TetraBoard 固有
- **引き継ぎの注意**: プロバイダーの名前と画像を初期値にしないこと、外部 URL のアイコンを使わないこと（既存の値も未設定として扱う）を保ってください。

### アイコン

- プリセットは 6 種（にこにこ将棋駒、おだやかな黒石、元気な白石、得意げな将棋駒、好奇心いっぱいの緑石、にこにこ赤石）で、ID は固定の UUID です。配信は `/api/avatars/{プリセット ID}` で `/assets/avatar-presets/v1/` の WebP を返します（`max-age=3600`）。
- 画像もプリセットもないアカウントには、内部 ID の FNV-1a ハッシュを 6 で割った余りで自動のプリセットを決めます。候補と順序は固定です。
- アップロード: ブラウザーで JPEG、PNG、WebP の 5 MiB 以下を選び、中央を正方形に切り抜いて 256×256 の WebP にします。サーバーは 1 MiB 以下、`image/webp`、RIFF と寸法 256×256 を確かめ、アニメーションを断ります。ゲストはアップロードできません。
- R2 のキーは `avatars/{UUID}.webp`、配信は `/api/avatars/{UUID}`（`public, max-age=3600`、ETag）。退会受付と削除待ちの画像は 404 にします。
- 置き換えた古い画像は `avatar_deletions` に入れ、ルームの参照（`room_avatar_refs`）がなくなってから R2 から消します。保存のたびと毎時に処理します。

- **根拠**: `packages/protocol/src/avatarPresets.ts:13`、`packages/protocol/src/avatarPresets.ts:27`、`apps/web/src/features/account/accountApi.ts:157`、`apps/worker/src/routes/accountProfileAvatar.ts:36`、`apps/worker/src/routes/accountAvatars.ts:5`、`apps/worker/src/routes/accountAvatars.ts:42`
- **区分**: Tetra 共通候補（UI）。プリセットの絵柄は TetraBoard 固有
- **引き継ぎの注意**: 自動アイコンの決め方（ハッシュと候補の順序）を変えると、全員の既定アイコンが変わります。

### 公開プレイヤーページとプレイヤー情報

- 画面は `/users/@{表示用 ID}`（登録者）と `/players/{公開参照 UUID}`（ゲスト、または登録者の UUID からの転送）。ログイン不要です。自分のページはマイページへ移します。
- API（いずれも `no-store`）:
  - `GET /api/player-profile`（ルーム、対局、公開参照 UUID、表示用 ID から引く。ゲーム別の戦績、レート、バッジ、ひとこと、お気に入りを任意で含む）
  - `GET /api/players/{UUID}/matches`（最近の公開棋譜、最大 20 局）
  - `GET /api/players/{UUID}/game-ratings`
  - `GET /api/players/{UUID}/tournament-wins`
- 公開する条件: 初回設定が済み、退会受付前で、登録者は名前と ID が今の規則に合うこと。統合済みのゲストの ID で引くと統合先を出します。ゲストにはレート、ひとこと、お気に入り、金色の枠を出しません。退会者は 404「退会したプレイヤーです。」。
- 応答の直前に本人の対応をもう一度引き、途中で変わっていたら 404「プロフィールを表示できません。」にします。
- カードの表示は `docs/specs/player-card.md` にあります。

- **根拠**: `apps/web/src/app/router.tsx:265`、`apps/worker/src/routes/playerProfileRoutes.ts:43`、`packages/contexts/account/src/use-cases/playerProfile.ts:56`、`packages/contexts/account/src/use-cases/playerProfile.ts:112`、`apps/worker/src/adapters/account/profiles.ts:43`、`README.md:544`
- **区分**: TetraBoard 固有（ゲーム別の戦績）。公開プロフィールの解決は Tetra 共通候補（認証）
- **引き継ぎの注意**: 公開の URL に表示用 ID を使うので、ID を変えると古い URL は使えなくなります。UUID の URL は今の ID の URL へ移ります。

### 称号

- 「🏆 大会優勝」（2 回以上は「×2」）を、公開大会の確定結果で 1 位になった人（同率 1 位を含む）に、公開プロフィールとマイページで出します。ゲストの優勝歴は統合で移ります。退会受付後は出しません。

- **根拠**: `apps/worker/src/routes/playerProfileRoutes.ts:61`、`apps/web/src/features/players/TournamentChampionTitle.tsx:69`、`README.md:556`
- **区分**: TetraBoard 固有
- **引き継ぎの注意**: 大会の側は [community.md](community.md) にあります。

### サポーターの表示（ヘッダー画像、金色の枠、サポーターバッジ）

- Premium の凍結中も API はあります。ヘッダー画像 `GET/POST /api/account/supporter/profile-header`、`GET /api/players/{UUID}/header`、`GET /api/players/{UUID}/header/{世代}`（画像は 1 MiB まで、1200×300 の WebP）、金色の枠 `POST /api/avatar-frames`（本文 32 KiB まで、公開するのは `avatarFrame: "gold"` だけ）、サポーターバッジ `GET /api/players/{UUID}/supporter-badge`。
- 振る舞いは [premium-puzzle-settings.md](premium-puzzle-settings.md) と `docs/specs/payments.md` にあります。

- **根拠**: `packages/protocol/src/profileHeader.ts:6`、`apps/worker/src/routes/profileHeaderRoutes.ts:65`、`apps/worker/src/routes/avatarFrameRoutes.ts:9`、`apps/worker/src/routes/playerProfileRoutes.ts:27`
- **区分**: Tetra 共通候補（課金）
- **引き継ぎの注意**: 特になし

## 同意の記録

- 版は `legalVersion`（今は `2026-11-26`）の 1 つで、再同意が必要な改定でだけ上げます。文言は「続けることで、利用規約に同意し、13歳以上であること、18歳未満の場合は保護者の同意を得ていることを確認します。」。チェックボックスはありません。
- 記録は `legal_consents`（アカウントごとに 1 行、`version`、`accepted_at_ms`）です。同じ版のときは日時を上書きしません。
- 書く時点: ゲストの作成、OAuth のログイン（開始時に `oauth_legal_consents` に state、プロバイダー、版を 10 分保存し、callback でセッションを発行できたら本人へ書く）、初回設定（`consentVersion` 必須）、プロフィール保存で `consentVersion` を送ったとき、入室（`X-Legal-Consent` 必須）、大会への参加（`X-Legal-Consent` 必須）。
- 終局後の登録の完了は、`legal_consents` が今の版でないと 403「利用規約と年齢条件を確認してください。」。
- `GET/POST /api/account/legal`（再同意）は Worker にありますが、Web から呼ばれていません。
- 退会で削除します。

- **根拠**: `packages/protocol/src/legalConsent.ts:1`、`apps/worker/src/adapters/privacy/consent.ts:7`、`apps/worker/src/routes/accountAuthRoutes.ts:131`、`apps/worker/src/adapters/privacy/oauthConsent.ts:7`、`apps/worker/src/flows/accountSeats/entryProfile.ts:16`、`apps/worker/src/routes/tournamentsParticipation.ts:25`、`apps/worker/src/routes/legalRoutes.ts:16`、`packages/contexts/account/src/use-cases/registration.ts:63`、`docs/specs/privacy.md:29`
- **区分**: Tetra 共通候補（運営）
- **引き継ぎの注意**: 規約の文書と版の詳細は [seo-brand-legal.md](seo-brand-legal.md) にあります。版を上げると、次の登録、参加、ログインの前に全員が再同意します。

## 回数制限と定期処理

| 対象 | 上限 | 根拠 |
| --- | --- | --- |
| ゲストの作成 | IP ごとに 1 分 20 回 | `apps/worker/src/routes/guestRoutes.ts:87` |
| `/api/account/*` の書き込み（初回設定、プロフィール） | 本人ごとに 1 分 20 回 | `apps/worker/src/routes/accountRoutes.ts:75` |
| ログイン方法の追加の開始 | 本人ごとに 10 分 5 回 | `apps/worker/src/adapters/account/loginProviderLinks.ts:87` |
| 退会の再認証の開始 | 本人ごとに 1 分 5 回 | `packages/contexts/privacy/src/domain/deletion.ts:1` |
| Better Auth の API | Better Auth の既定（未確認） | `apps/worker/src/adapters/account/auth.ts:159` |

- 毎時（`0 * * * *`）の処理で、期限切れの `login_provider_links`、`guest_sessions`、`guest_oauth_flows`、`session`、`verification`、`deletion_provider_authorizations`、`deletion_flows`、`oauth_legal_consents`、`registration_oauth_states`、`deletion_challenges`、解除から 10 分を過ぎた `deletion_provider_releases`、1 日より古い `rateLimit` を消します。

- **根拠**: `apps/worker/src/scheduledMaintenance.ts:101`、`apps/worker/wrangler.jsonc:68`
- **区分**: Tetra 共通候補（認証）
- **引き継ぎの注意**: `rateLimit` は Better Auth と自前の制限で同じ表を共有しています。

## 食い違い・未決・見直し候補

### docs と実装の食い違い

- 管理画面の保護: ADR 0005 は「Cloudflare Access で保護し、アカウント ID の一覧による自前の認可はやめます」とし、状態は「管理画面を縮小する部分は有効」です。実装は `ADMIN_ACCOUNT_IDS` と Google のセッションで判定し、Cloudflare Access の照合はありません。`docs/adr/0005-posthog-and-admin.md:21`、`apps/worker/src/admin/auth.ts:24`
- セッションの延長: README は「有効なセッションで通常のアカウント確認や認証を使うAPIへアクセスし、更新時期に達している場合は…更新します」とします。ログイン方法の一覧、追加の開始、追加の callback は `refresh: false` で延長しません。`README.md:349`、`apps/worker/src/routes/loginProviderRoutes.ts:48`、`apps/worker/src/routes/loginProviderRoutes.ts:196`
- ゲストの自動名: README は自動名「ゲストxxxxx」と名前設定済みの区別を書いています。今の作成 API は名前を必須にしていて、新しいゲストは常に名前設定済みになります。自動名の経路は旧データにだけ残ります。`README.md:326`、`apps/worker/src/routes/guestRoutes.ts:55`、`packages/contexts/account/src/use-cases/guestAccounts.ts:43`

### 未決

- Better Auth の既定に任せている値（state Cookie の属性と期限、セッション Cookie の属性の細部、回数制限の規則、`session.ipAddress` を取るヘッダー）は、コードからは確かめていません。`apps/worker/src/adapters/account/auth.ts:142`
- X の残高切れの時の HTTP の状態、コード交換が止まるか、期限切れトークンの取り消しの応答は未確認です（ADR 0022 の「影響と未決」）。`docs/adr/0022-x-login.md:92`
- 追加連携で続けて 2 回の認可を求めなくなったことで、Google と Discord の同意画面の出方が変わるかは未確認です。`docs/adr/0021-link-login-method-without-reauth.md:55`
- 旧形式（ミリ秒の整数）の `session.expiresAt` の行が今の D1 に残っているかは未確認です。`apps/worker/src/adapters/account/sessionExpiry.ts:1`
- ADR 0005 の Cloudflare Access への切り替えを、今後も行うかは決まっていません。`docs/adr/0005-posthog-and-admin.md:21`

### 見直し候補

- `GET/POST /api/account/legal`（再同意）は Web から使われていません。版を上げたときの再同意は、入室やログインの開始で版を送る形で取っています。`apps/worker/src/routes/legalRoutes.ts:16`
- セッションの期限の比較が混在しています。定期処理は `expiresAt < ISO 文字列`、プロフィール保存の登録の照合は `s.expiresAt>ISO 文字列`、ほかは `sessionExpiryMsSql` です。SQLite では整数は文字列より常に小さいので、整数の行があると定期処理で期限前に消え、プロフィール保存の照合は常に失敗します。`apps/worker/src/scheduledMaintenance.ts:111`、`apps/worker/src/adapters/account/profileWrites.ts:50`、`apps/worker/src/adapters/account/sessionExpiry.ts:2`
- `guest_room_link_expired` のエラーには専用の文言がなく、一般の「ログインを完了できませんでした。…」になります。`apps/worker/src/routes/guestLinkOAuth.ts:25`、`apps/web/src/features/account/AccountPages.tsx:151`
- 席や待機を持つゲストは、ふつうのログインもできません（ゲストの連携として扱われ 409 になる）。結果からの連携を除き、先に退室させる必要があります。`packages/contexts/account/src/use-cases/guestLink.ts:20`、`apps/worker/src/routes/accountAuthRoutes.ts:113`
- 連携の解除、ほかのセッションの失効、追加の通知がありません。盗まれたセッションへの対処は問い合わせ頼みです。`docs/adr/0021-link-login-method-without-reauth.md:52`
- Better Auth 1.7.5 の内部の差し替え（D1 batch の登録、`updateAccount` の条件、Discord の PKCE の付け足し）は、版の更新や Tetra ID への移行で作り直しが要ります。`apps/worker/src/adapters/account/oauthRegistration.ts:73`、`apps/worker/src/routes/accountAuthRoutes.ts:63`、`apps/worker/src/adapters/account/loginProviderOAuth.ts:52`
