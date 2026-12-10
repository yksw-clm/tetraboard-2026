# 対局・ルーム・レート戦・記録の棚卸し

対局ルーム（作成、入室、観戦、退室、再戦、共有）、ロビー（総合とゲーム別）、レート戦（待機、組み合わせ、CPU 補充、レート計算）、記録（終局保存、履歴、公開棋譜、戦績、ランキング、バッジ）が、develop の 691195d8 時点で実際にどう動くかを書きます。WebSocket のメッセージは [realtime.md](realtime.md)、HTTP API の一覧は [api.md](api.md)、D1 の表は [data.md](data.md)、ゲームのルールは [games.md](games.md)、CPU は [cpu-ai-tools.md](cpu-ai-tools.md)、大会は [community.md](community.md) にあります。

## ルーム

### 作成とルールの選択

- ルームは「ルームを作る」（通常）と「CPUと遊ぶ」（`quickPlay: true`）の 2 つの入口で作ります。どちらも 6 ゲームすべてで使えます。
- 作成時に選ぶ項目は、ゲーム、モード（四人ゲームのシングルス／ダブルス）、持ち時間と秒読み、四人将棋の三人攻撃禁止（既定 ON）、五目並べの禁じ手、ルーム名、CPU レベル（「CPUと遊ぶ」だけ）です。
- 公開・非公開の設定はありません。すべてのルームが公開ロビーに載り、誰でも観戦できます。作成ダイアログに「対局の棋譜・結果は公開されます。」と出します。
- 持ち時間は「なし・1分・3分・5分・10分」、秒読みは「なし・10秒・30秒」から選びます。両方なしは画面とサーバーの両方で拒否します。初期値は 5 分＋30 秒です。
- 持ち時間を使い切ると、その手番から毎手の秒読みに入ります。未使用分は持ち越しません。持ち時間なしなら最初の手から秒読みです。
- ルーム名は任意です。前後の空白を除いて見た目の文字数で 1〜20 文字、UTF-16 で 256 コード単位以下、改行と URL らしき文字列は不可です。作成欄の初期値は「（ホスト名）の部屋」で、画面だけが入れ、サーバーは補いません。
- 「CPUと遊ぶ」は作成者を準備完了にし、定員まで CPU を入れます（四人ゲーム 3 体、二人ゲーム 1 体）。CPU レベルは Lv1（よわい）／Lv2（ふつう）で初期値 Lv1、全 CPU に同じレベルを入れます。開始はホストの操作を待ちます。
- 部屋番号は 0〜99999 を一様乱数で選んだ 5 桁です。使用中なら最大 20 回選び直し、すべて使用中なら `code_unavailable`（503）を返します。
- ルーム作成の回数制限はコードにありません。

- **根拠**: `packages/protocol/src/rooms.ts:26`、`packages/protocol/src/rooms.ts:36`、`packages/protocol/src/rooms.ts:80`、`packages/protocol/src/rooms.ts:1043`、`apps/worker/src/flows/roomEntry.ts:21`、`apps/worker/src/flows/roomEntry.ts:80`、`apps/web/src/features/lobby/RoomEntryDialog.tsx:97`、`docs/specs/room.md:117`、`docs/specs/room.md:120`、`docs/specs/room.md:126`、`docs/specs/room.md:151`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 時間設定のプリセット外の値と両方なしをサーバーでも拒否します。ルーム名は設定（`settings`）・棋譜・対局履歴に含めない最上位の任意項目で、保存済みの値は規則が変わってもそのまま読みます（`docs/specs/room.md:74`）。

### 部屋番号、招待 URL、参加資格

- 招待 URL は `/rooms/:id?invite=<instanceId>` です。部屋が閉じたあとに同じ番号が再利用されても、`instanceId`（部屋の世代）が違えば参加・閲覧へ進めません。番号だけの URL は、その時点の同じ番号の部屋を指します。
- 参加資格は部屋ごとに発行する 64 桁の 16 進トークンで、サーバーは SHA-256 のハッシュだけを持ちます。画面はタブごとの `sessionStorage`（`tetraboard:room:<番号>:membership`）に保存し、同じタブの再読み込みでは本人として戻ります。
- 有効な参加資格がない人がルーム URL を開くと観戦者として扱います。
- 「ルーム番号で参加」の入力欄は画面にありません。参加は公開一覧と招待 URL からです。
- 招待リンクを開いた未参加者には、待機中で空席がある場合に参加ダイアログを 1 回だけ自動で出します。表示済みの記録は同じタブ・同じ部屋世代ごとに `sessionStorage` に持ちます。

- **根拠**: `docs/specs/room.md:114`、`docs/specs/room.md:116`、`apps/worker/src/flows/roomEntry.ts:29`、`apps/worker/src/flows/roomEntry.ts:35`、`apps/web/src/shared/roomMembership.ts:8`、`apps/web/src/features/room/useRoomInvitation.ts:44`、`README.md:99`、`README.md:268`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 古い要求・応答は部屋世代、局 ID、局面の版で捨てます（`docs/specs/room.md:22`）。参加資格は Tetra ID の認証とは別の、部屋ごとの資格です。アカウント認証だけでは資格を再発行しません（`docs/specs/room.md:112`）。

### 入室、席、ホスト、準備、開始

- 未ログインはゲストとして 1〜10 文字のニックネームで入ります。ログイン中は設定済みプロフィールで入ります。認証の取得に失敗した場合は入れません。ゲストアカウントの自動作成は [account-auth.md](account-auth.md) を参照します。
- 入室時の名前・アイコンを席に固定します。後からプロフィールを変えても既存の席は変わりません。
- 1 アカウントは全ルーム・大会待機・レート戦待機を通して 1 席だけです。別の席を持っていると `account_seated`／`account_busy`（409）で断ります。
- 入室の拒否理由は、部屋なし（404）、世代違い（410 `room_changed`）、レート戦の専用ルーム（409 `matchmaking_required`）、大会ルーム（409 `tournament_required`）、開始済み（409 `room_started`）、満席（`room_full`）です。
- 作成者がホストです。ホストが待機中に抜けると、最も早く入室した人へホストを移します。
- 新しい参加者は準備未完了です。準備状態は本人が取り消すまで残り、切断や再読み込みでは消えません。CPU は常に準備完了です。
- 開始はホストの明示操作だけです。定員が埋まり、人間全員が準備完了かつ接続中で、登録手続き中の人がいないときだけ開始できます。全員がそろっても自動では始めません。

- **根拠**: `packages/contexts/room/src/use-cases/join.ts:21`、`packages/contexts/room/src/use-cases/start.ts:16`、`apps/worker/src/routes/roomEntryRoutes.ts:103`、`apps/worker/src/flows/accountSeats/reserve.ts:59`、`docs/specs/room.md:109`、`docs/specs/room.md:123`、`docs/specs/room.md:128`

- **区分**: TetraBoard 固有（1 アカウント 1 席の制御は Tetra 共通候補（認証）と関わる）

- **引き継ぎの注意**: 席の予約は取り消しのフェンスで、古い席の解放が新しい席を消さないようにしています（`docs/specs/room.md:15`）。認証の障害をゲスト扱いにしません（`docs/specs/room.md:18`）。

### 待機中のルーム設定

- 待機中のホストは「ルーム設定」ダイアログで、ルーム名、モード、時間、CPU の追加・削除・レベル、ゲーム固有の設定を下書きとして編集し、「適用」でまとめて送ります。
- サーバーはホスト権限、待機状態、定員、編集開始時のルーム情報（`publicUpdatedAtMs`）を確かめ、すべて有効なときだけ一度に反映します。途中で入退室や他の変更があれば `room_changed` で断り、画面は下書きを残して「設定を読み直す」を案内します。
- 対局設定が実際に変わったら人間全員の準備を解除します。ルーム名だけの変更では解除しません。
- ログイン中のホストが CPU のいない部屋へ CPU を足すときは、「CPUを含んだ対局は、戦績に反映されません。」の確認を毎回出します。ゲストには出しません。
- 運営者は管理画面から部屋番号を指定してルーム名を消せます。

- **根拠**: `README.md:247`、`README.md:248`、`docs/specs/room.md:76`、`docs/specs/room.md:124`、`docs/specs/room.md:125`、`apps/worker/src/routes/roomAdminRoutes.ts:11`、`packages/contexts/room/src/use-cases/settings.ts:1`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 対局開始後は設定を変えられません。再戦は現在の設定を引き継ぎます。

### CPU 席と外部 AI の枠

- CPU には参加資格を発行しませんが、席数には数えます。CPU は手番開始から最低 2,000ms 待ってから指します。
- 外部 AI を使う CPU は、ゲームごとの CPU 枠（Durable Object `CpuCapacity`）を予約します。上限は二人ゲームが 4 局・4 席・1 局 1 席、四人ゲームが 4 局・12 席・1 局 3 席です。
- 枠を使うのは、レート戦の補充 CPU、通常ルームの四人リバーシ（シングルス）の CPU、通常ルームの将棋 Lv2 です。本番は `AI_RATED_ONLY=true` で、通常ルームは外部 AI を使いません。
- 枠が足りないと通常ルームの開始が失敗し、「時間をおいて再度開始してください。」と出ます。

- **根拠**: `apps/worker/src/durableObjects/cpuCapacity.ts:3`、`apps/worker/src/adapters/room/cpuCapacity.ts:8`、`apps/worker/src/adapters/room/ai/aiService.ts:17`、`apps/worker/src/adapters/room/games/four-reversi/cpuAdapter.ts:89`、`apps/worker/src/adapters/room/games/shogi/cpuAdapter.ts:76`、`apps/web/src/features/room/useRoomTransport.ts:101`、`apps/worker/wrangler.jsonc:84`、`packages/contexts/room/src/use-cases/processDeadlines.ts:16`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: CPU の強さと待ち時間を変えるのは仕様変更です（`docs/specs/room.md:57`）。CPU の中身は [cpu-ai-tools.md](cpu-ai-tools.md) にあります。

### 観戦

- 観戦者は名前入力なしで入れます。人数の上限、観戦者数の表示、配信の遅延はありません。WebSocket には認証なしでつながり、対局者と同じルームの状態とチャットを受け取ります。
- ルームの状態の取得（GET）も認証は要りません。
- 観戦者はチャットとスタンプを見るだけで、送れません。通報には、部屋が発行する観戦用トークン（HMAC 付き）を使います。
- 待機中で空席があれば、状況カードの「参加する」から参加へ切り替えられます。
- 観戦と保存棋譜には盤面の回転ボタンがあり、押すたびに時計回り 90 度回します。回転は画面内だけで持ち、再読み込みや別ルームへの移動で初期方向へ戻ります。

- **根拠**: `apps/worker/src/durableObjects/gameRoom/fetch.ts:32`、`apps/worker/src/routes/roomRoutes.ts:55`、`apps/worker/src/routes/roomRoutes.ts:152`、`apps/worker/src/durableObjects/gameRoom/viewerTokens.ts:22`、`apps/worker/src/durableObjects/gameRoom/reports.ts:25`、`README.md:266`、`README.md:274`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 観戦の接続数に上限がありません（見直し候補）。チーム内チャットなどゲーム固有の扱いは [games.md](games.md) にあります。

### 退室、切断、再接続、脱落

- 明示的な退室では参加資格を失効させます。待機中の退室は席を空けます。対局中の退室は脱落です。
- 切断すると 30 秒の復帰期限を付けます。期限内に戻れば同じ対局に戻れます。過ぎると正式な通信切れとして脱落します。復帰待ちの間も手番と時計は止めません。
- 同じ参加資格のタブが 1 つでも接続中なら切断とは扱いません。ページを離れると接続を切りますが、資格は残します。タブを隠しただけでは切りません。
- 期限切れや投了の後も、同じ資格で部屋を閲覧できます。再び対局には入れません。
- 投了は自分の手番だけです。
- 準備・設定・開始・着手・チャット・スタンプの応答待ちは各 10 秒が上限です。超えたら再接続中の表示で操作を止め、状態を取り直します。自動では再送しません。
- 人間の席がなくなった部屋は、CPU や観戦者が残っていても閉じます。対局中に最後の人間が抜けたら、脱落による終局を先に判定し、未決着なら CPU を止めて閉じます（四人リバーシのレート戦は CPU だけで終局まで進めます）。

- **根拠**: `packages/contexts/room/src/use-cases/leave.ts:12`、`packages/contexts/room/src/use-cases/participants.ts:4`、`packages/contexts/room/src/use-cases/ports.ts:80`、`apps/worker/src/durableObjects/gameRoom/storageKeys.ts:6`、`apps/worker/src/adapters/room/games/four-reversi/cpuAdapter.ts:87`、`docs/specs/room.md:143`、`docs/specs/room.md:144`、`docs/specs/room.md:145`、`docs/specs/room.md:150`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 着手と投了の拒否理由の確認順（状態→本人→古い局面→時計→脱落→手番）は開発者が決めた契約です（`docs/specs/room.md:27`）。期限の処理順（早い順、同時刻は時間切れが先）も契約です（`docs/specs/room.md:41`）。

### ルーム内チャットとスタンプ

- チャットは対局者だけが送れます。1 件 100 文字（見た目の文字数）まで、URL 不可、同じ送信者からはスタンプと合わせて 3 秒に 1 件までです。旧形式の 200 文字までの過去投稿は読めます。
- 投稿とシステムログを合わせて直近 100 件だけ持ち、再戦に引き継ぎ、部屋を閉じると消します。
- 自分の画面で任意の送信者を非表示にでき、その記録はタブの `sessionStorage` に部屋世代ごとに持ちます。通報と運営の削除・送信停止は [community.md](community.md) にあります。
- スタンプは 6 種類固定です（👋よろしく！、👍いいね！、🙏ありがとう！、😮びっくり！、👏おつかれさま！、😭泣く）。着席中の人間だけが送れ、脱落後も在室中なら送れます。カードの上に 3 秒表示します。
- スタンプはライブ通知だけで、チャット履歴・棋譜・記録に残しません。再読み込み・再接続では再表示しません。

- **根拠**: `packages/protocol/src/rooms.ts:931`、`packages/protocol/src/rooms.ts:937`、`packages/protocol/src/stamps.ts:3`、`packages/protocol/src/stamps.ts:13`、`apps/worker/src/durableObjects/gameRoom/chat.ts:40`、`apps/web/src/features/room/useRoomChat.ts:45`、`docs/specs/room.md:301`、`docs/specs/room.md:307`、`docs/specs/room.md:316`

- **区分**: Tetra 共通候補（運営：チャットの通報・モデレーション）。スタンプの種類と表示は TetraBoard 固有

- **引き継ぎの注意**: 表示・サウンド設定（効果音、スタンプ表示、着手アニメーション）は `localStorage` にブラウザ単位で持ちます（`docs/specs/room.md:178`）。

### 終局、結果表示、再戦

- 終局すると、サーバーは同じ部屋を再戦待機へ戻します。直前 1 局の棋譜と結果は次局の開始か部屋の閉鎖まで残し、「結果」ボタンから見られます。
- 結果ダイアログは、終局を検知してから 1 秒後に対局者・観戦者とも 1 回だけ自動で出します。終了済みの部屋に入ったときや再読み込みでは出しません。
- 再戦待機では、退室済みの人を席から外し、人間全員の準備を解除します。未接続の人は元の切断時刻から 30 秒まで席を残します。ホストが抜けていれば残った最古の人へ移します。人間がいなければ部屋を閉じます。
- 再戦の開始もホストの操作です。CPU とそのレベル、時間設定などは引き継ぎます。
- ゲスト本人には結果の下に「アカウントを連携しよう」を出します。連携と席の保持（10 分）は [account-auth.md](account-auth.md) を参照します。
- レート戦と大会のルームは直接の再戦を受け付けません。レート戦は「もう一度マッチング」、大会は「次の対局」です。

- **根拠**: `packages/contexts/room/src/use-cases/rematch.ts:5`、`docs/specs/room.md:61`、`docs/specs/room.md:130`、`docs/specs/matchmaking.md:26`、`README.md:258`、`README.md:263`、`README.md:386`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 終局の処理順（棋譜と局面→利用イベント→保存待ち→席の処理→待機ルームの作成）は契約です（`docs/specs/room.md:61`）。

### CPU 戦の後に友達を誘う

- 終局した対局の人間が本人 1 人だけ（ほかは全部 CPU）のとき、本人の結果ダイアログに全幅の「友達と遊ぶ」を出します。レート戦・大会・人間 2 人以上の対局・観戦者には出しません。
- 押すと今のルームから退室し、同じゲームの通常ルームを作ります。持ち時間、モード、三人攻撃禁止、禁じ手を引き継ぎ、CPU は引き継ぎません。作成後は共有ダイアログを 1 回開きます。
- 退室に失敗したら「退室できませんでした。再度お試しください。」を出します。押したときと作成時でアカウントや同意文の版が違えば作りません。

- **根拠**: `apps/web/src/features/room/InviteAfterCpuButton.tsx:34`、`docs/specs/room-sharing.md:36`、`docs/specs/room-sharing.md:43`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 作成の依頼はロビーへの移動 1 回だけ有効で、戻る操作で作り直しません（`docs/specs/room-sharing.md:45`）。

### ルーム共有（ダイアログ、X での募集、OGP）

- 通常の作成に成功した作成者には、共有ダイアログを 1 回だけ自動で開きます。「CPUと遊ぶ」・参加・観戦・再読み込みでは開きません。ルーム情報の「ルームを共有」からは誰でも開けます。
- 共有 URL は招待 URL と同じで、参加資格トークンは含めません。コピー成功は 3 秒の toast です。
- 「Xで対戦相手を募集」は X の投稿画面を別タブで開きます（Web Intents）。本文は「[ゲーム名]の対戦相手を募集中！」「ブラウザですぐ遊べます。気軽に参加してください！」「[ルームURL]」「#[ゲーム名] #TetraBoard」の 4 行です。満室・対局中は押せません。
- Worker はルーム URL の初期 HTML にゲーム別の OGP を入れます。画像はゲームごとの静的画像（1200×630）で、人数や名前は入れません。存在しない・世代違いの URL は共通カードにします。ルームの HTML は `noindex` です。

- **根拠**: `apps/web/src/features/room/RoomShareDialog.tsx:26`、`apps/worker/src/roomShareHtml.ts:36`、`docs/specs/room-sharing.md:27`、`docs/specs/room-sharing.md:57`、`docs/specs/room-sharing.md:65`、`docs/specs/room-sharing.md:78`

- **区分**: Tetra 共通候補（UI：共有ダイアログと X の投稿画面、OGP の配信）

- **引き継ぎの注意**: 自動投稿、X の API 連携、ルームごとの画像生成はしない決まりです（`docs/specs/room-sharing.md:14`）。

### 対局結果の X 共有と公開棋譜からの導線

- 結果ダイアログの本人にだけ黒地の共有ボタンを出します。1 位（同率含む）か勝利なら「フォロワーに自慢する」、それ以外は「結果をポストする」です。将棋の引き分けは後者です。
- 本文には結果の文と公開棋譜 URL `/matches/:matchId` を入れます。例は「四人リバーシ（オセロ）で1位になりました！🏆」「2位でした！」「勝ちました！🏆」「対局しました。結果は敗北でした。」「引き分けでした。」です。
- 公開棋譜の初期 HTML にはゲーム別の固定 OGP 画像を入れ、`no-store` で返します。
- 公開棋譜の上端に「[ゲーム名]は登録なしで、ブラウザからすぐ遊べます。」と「[ゲーム名]を遊ぶ」の帯を出し、押すとロビーへ移ります。本人用の棋譜には出しません。

- **根拠**: `apps/web/src/features/room/ResultShareButton.tsx:66`、`apps/worker/src/matchSharing/html.ts:1`、`docs/specs/result-sharing.md:5`、`docs/specs/result-sharing.md:7`、`docs/specs/result-sharing.md:15`、`docs/specs/result-sharing.md:23`

- **区分**: Tetra 共通候補（UI：結果の共有）

- **引き継ぎの注意**: 棋譜の保存を確かめる間は共有準備中にし、準備の失敗で再戦や退室を妨げません。

### ルームの寿命と片付け

- 待機中・対局中・再戦待機中の部屋は、最後の活動（入退室、設定、準備、着手、チャット、スタンプ）から 24 時間で閉じます。閲覧と再接続は活動に含めません。対局中のレート戦の部屋はこの 24 時間の判定から外れます。
- 閉じると部屋の Durable Object の状態、参加資格、チャットを消します。終局済み対局の保存待ちは閉じても残します。
- 公開一覧の索引（`room_index`）の閉じた行は 30 日残し、毎時の定期処理で 25 件ずつ消します。

- **根拠**: `packages/contexts/room/src/use-cases/processDeadlines.ts:15`、`packages/contexts/room/src/use-cases/processDeadlines.ts:108`、`packages/contexts/room/src/use-cases/close.ts:4`、`apps/worker/src/adapters/room/games/shogi/cpuAdapter.ts:75`、`apps/worker/src/adapters/room/roomIndexRetention.ts:3`、`apps/worker/src/scheduledMaintenance.ts:75`、`apps/worker/wrangler.jsonc:68`、`docs/specs/room.md:131`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 保存した状態には版（今は 1）があり、古い版は最初に読んだとき 1 回だけ移します（`docs/specs/room.md:88`）。

## ロビー

### 総合ロビー（`/`）

- 上から、紹介文、ゲーム一覧、公開ルーム、全ゲームの大会一覧、最近の対局の順に並べます。767px 以下では大会一覧を最近の対局の下へ移します。
- ゲーム一覧は四人将棋・四人リバーシ・四人五目並べ・将棋・リバーシ・五目並べの順です。レート対応 4 ゲームには本人レートとレート戦の受付状態を出します。確定レートは整数、認定中は「認定中 2/5局」、有効局なしは「認定前 0/5局」です。未ログイン・ゲストには本人レートを出しません。
- 受付状態と本人レートは `/lobby/game-ratings` の 1 回の要求で取り、キャッシュしません。1 ゲームの失敗でもほかは表示します。
- 公開ルームの絞り込みは「すべて／四人用／二人用」（ゲームの定員で、サーバーで適用）と「参加できるルームのみ」（画面内で適用）です。条件は保存しません。
- 「ルームを作る」はゲーム選択ダイアログを開き、選んだロビーへ移って作成ダイアログを開きます。移動だけでは作りません。
- 公開一覧のエラーは「一覧を取得できませんでした。もう一度お試しください。」（503）です。

- **根拠**: `apps/worker/src/routes/generalLobbyRoutes.ts:29`、`apps/worker/src/routes/generalLobbyRoutes.ts:50`、`apps/worker/src/routes/generalLobbyRoutes.ts:26`、`apps/web/src/features/lobby/GeneralLobbyPage.tsx:1`、`README.md:80`、`README.md:84`、`README.md:86`、`README.md:87`、`README.md:88`、`README.md:90`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 検索向けの初期 HTML とサイトマップはこのファイルの範囲外です（`README.md:108`）。ゲームの並びは共通カタログの登録順で、追加したゲームは末尾に入れます。

### 公開ルームの一覧（総合とゲーム別で共通）

- 並びは「待機中で空席あり → 待機中で満席 → 対局中」、同じ分類の中は公開情報の更新日時の降順、部屋番号の降順です。サーバーは 20 件ずつ返し、画面は最後のページまで取り切ってから一括で入れ替えます。
- 前面にある間は 10 秒ごとに全ページを取り直します。隠れたら止め、戻ったら先頭から取り直します。自動更新ではスクロール位置を保ち、手動の「更新」だけスピナーを出します。
- カードには盤面図、ゲーム名・モード、持ち時間・秒読み、ルーム名（なければ「ホスト名の部屋」）、5 桁の番号、「募集中／満員／対局中」、参加者のアイコン（ホストに王冠）、人数、観戦・参加の操作を出します。大会ルームは「大会へ」を出します。
- 大会戦は「大会1局目」、レート戦は「レート戦 #1」と通し番号で呼びます。番号は D1 で大会ごと・レート戦のゲームごとに採番し、再試行でも同じ番号を返します。欠番は許します。
- 参加時には部屋の現在の状態と世代をサーバーで確かめ直し、参加できない理由を出します。

- **根拠**: `apps/worker/src/adapters/room/roomIndexRead.ts:32`、`apps/worker/src/adapters/room/roomIndexRead.ts:58`、`apps/web/src/features/lobby/useGeneralLobbyRooms.ts:142`、`apps/worker/src/adapters/record/matchSequences.ts:5`、`README.md:91`、`README.md:96`、`README.md:98`、`README.md:100`、`README.md:468`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 一覧が一時的に古いことがある前提で、参加・観戦時に部屋の状態を確かめます（`docs/specs/room.md:120`）。

### ゲーム別ロビー（`/games/:game`）

- 6 ゲームそれぞれのロビーがあります。「CPUと遊ぶ」と「公開ルームを作る」の 2 ボタン、公開ルーム、ランキング、最近の対局、お知らせ、大会の入口、掲示板のプレビューを置きます。
- 767px 以下は「対局」「ランキング」「投稿」「大会」の 4 タブです。
- 「CPUと遊ぶ」はブラウザ内の練習対局（記録なし）を始めます。オンラインの「CPUと遊ぶ」ルームとは別です（[games.md](games.md) を参照）。
- 公開ルームは 1 列で初期 3 件を出し、「すべてのルームを見る」で取得済み全件を広げます。四人ゲームは「すべて／シングルス／ダブルス」と「参加できるルームのみ」で絞れます。
- 最近の対局は 3 行の簡潔表示で、「もっと見る」で最大 20 件のダイアログを開きます。
- 作成ダイアログの入力値はロビーを表示している間だけ保ちます。ゲスト名の初期値は登録からの復元入力、なければ `localStorage` の保存名です。
- `?matchmaking=1` でレート戦ダイアログを開きます。旧 URL `/games/four-reversi/matchmaking` と `/games/shogi/matchmaking` はここへ転送します。

- **根拠**: `apps/web/src/features/lobby/LobbyList.tsx:61`、`apps/web/src/app/router.tsx:190`、`apps/web/src/features/matchmaking/paths.ts:6`、`README.md:119`、`README.md:120`、`README.md:121`、`README.md:122`、`README.md:125`、`README.md:126`、`docs/specs/room.md:110`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: ロビーの 2 ボタンの寸法・並びの細かな規則は `README.md:119` にあります。ロビーチャット・掲示板は [community.md](community.md) です。

## レート戦

### 共通の待機と成立

- 対象は四人将棋、四人リバーシ、将棋、リバーシです。登録アカウントだけが参加でき、ゲストは 403（「○○のレート戦には登録アカウントが必要です。」）です。
- 待機列はゲームごとの Durable Object `MatchmakingCoordinator` です。操作は join・heartbeat・cancel・takeover の 4 つで、`Origin` が `APP_ORIGIN` と違えば 403 です。
- 画面は操作元のタブから 10 秒ごとに heartbeat を送ります。30 秒届かなければ待機は失効します。明示の取消・ログアウト・退会で待機を終えます。再読み込みだけでは取り消しません。
- 1 アカウントにつき、通常席・大会待機・レート戦待機を合わせて 1 つです。同じ操作 ID の再送は同じ待機を返し、終わった操作の再送では新しい待機を作りません。
- 別タブ・別端末では「このタブで続ける」（takeover）で操作元を明示的に切り替えます。待機の情報はタブの `sessionStorage` に持ちます。
- 成立後、専用ルームを作り、人間全員が接続したら 5 秒数えて自動で始めます。準備から 30 秒で入室とカウントダウンを終えなければ、未接続者を外して残りを元の待機順で戻します。
- 専用ルームは観戦できますが、通常参加・設定変更・手動開始・直接再戦はできません。対局開始後に人間を CPU へ置き換えません。
- 受付フラグ（`MATCHMAKING_ENABLED` など）が無効か AI サービスが未設定なら新規参加を断ります（「レート戦は現在受け付けていません。」503）。本番構成では 4 ゲームとも有効です。

- **根拠**: `apps/worker/src/routes/matchmaking.ts:104`、`apps/worker/src/routes/matchmaking.ts:134`、`apps/worker/src/routes/matchmaking.ts:139`、`apps/worker/src/routes/matchmaking.ts:145`、`packages/protocol/src/matchmaking.ts:3`、`packages/contexts/matchmaking/src/use-cases/join.ts:15`、`apps/worker/src/flows/matchmakingRoom/prepare.ts:43`、`apps/web/src/features/matchmaking/useMatchmaking.ts:318`、`apps/web/src/features/matchmaking/matchmakingStorage.ts:17`、`apps/worker/src/adapters/matchmaking/ratedMatchmaking.ts:56`、`apps/worker/wrangler.jsonc:82`、`docs/specs/matchmaking.md:14`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 複数の保存先を操作 ID 付きの予約と回復で整合させる決まりです（`docs/specs/matchmaking.md:31`）。AI サービスへ本人・待機列・席予約を渡しません（`docs/specs/matchmaking.md:32`）。待機列のキーは時計を変えた後も復旧のため旧値を保ちます（例: 将棋は `shogi:300000:30000:rated-v1`）。

### 時計と CPU 補充の時刻

| ゲーム | 持ち時間 | 秒読み | 席 | CPU 補充を試みる待機時間 |
| --- | --- | --- | --- | --- |
| 四人将棋 | なし | 一手 30 秒 | 4 | 20 秒 |
| 四人リバーシ | なし | 一手 30 秒 | 4 | 20 秒 |
| 将棋 | 10 分 | なし（切れ負け） | 2 | 15 秒 |
| リバーシ | 5 分 | なし（切れ負け） | 2 | 15 秒 |

- 四人将棋は三人攻撃禁止 ON、シングルスに固定です。
- 時計を変える前に成立した局は、保存済みの時計で続け、レートにも反映します（将棋の 5 分＋30 秒、リバーシの 3 分、四人ゲームの 3 分切れ負け）。

- **根拠**: `packages/protocol/src/matchmaking.ts:13`、`packages/protocol/src/matchmaking.ts:21`、`packages/protocol/src/matchmaking.ts:27`、`packages/protocol/src/matchmaking.ts:31`、`packages/contexts/rating/src/domain/policy.ts:18`、`docs/specs/matchmaking.md:77`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 通常ルーム・大会の時計はこの表と関係ありません。

### 組み合わせ（将棋・リバーシ）

- 最も長く待っている人を起点に、レート差 100 以内の相手を探します。起点の待機 5 秒から 200 以内、10 秒から 300 以内へ広げます。
- 15 秒で相手がいなければ、起点のレートに最も近い基準レートの CPU を 1 席補充します。同じ距離なら基準レートの低い方です。
- 待機順は受付順の通し番号（`sequence`）です。

- **根拠**: `packages/contexts/matchmaking/src/domain/ratedMatchmaking.ts:54`、`packages/contexts/matchmaking/src/domain/ratedMatchmaking.ts:59`、`packages/contexts/matchmaking/src/domain/shogiCpuProfiles.ts:18`、`packages/contexts/matchmaking/src/domain/state.ts:76`、`docs/shogi-rated-match.md:20`、`docs/reversi-rated-match.md:17`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 起点以外どうしの組み合わせは試しません。

### 組み合わせ（四人将棋・四人リバーシ）

- 待機順の先頭 16 人を候補にします。四人リバーシは待機開始時刻、同時刻なら操作 ID の昇順で並べます（四人将棋は通し番号順）。
- 候補に有効局 10 局未満、または σ が β（25/6）を超える人がいれば、先頭 4 人で成立させます。
- 全員の推定が安定していれば、最古の人を含む 4 人組で μ の最大差が最小の組を選びます。許す差は 10 秒未満で β、10〜20 秒で 2β です。
- 20 秒で制限を外し、人間が 4 人未満なら不足席を CPU で補います。CPU は認定済みの人間の μ の中央値（偶数なら中央 2 値の平均、全員認定中なら 25）に最も近い採用済みプロファイルで、同じ局の補充席はそろえます。
- 四人リバーシの CPU 候補は Lv1・Lv2・Lv3・Lv5（較正版 `four-reversi-lv1-lv5-v1`）です。四人将棋はヨツメ（4,096）・シテン（16,384）・カコイ（65,536）です。

- **根拠**: `packages/contexts/matchmaking/src/domain/fourReversiSelection.ts:16`、`packages/contexts/matchmaking/src/domain/fourReversiSelection.ts:40`、`packages/contexts/matchmaking/src/domain/fourReversiSelection.ts:90`、`packages/contexts/matchmaking/src/domain/fourShogiSelection.ts:15`、`packages/contexts/matchmaking/src/domain/waits.ts:4`、`packages/protocol/src/ratedCpuNames.ts:14`、`docs/specs/matchmaking.md:125`、`docs/specs/matchmaking.md:144`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 内部の「推定が安定」（10 局以上）と公開レートの認定（5 局）は別の条件です。CPU のプロファイル ID・hash・μ が登録値と一致しなければ受付を止めます。

### CPU の枠、待機人数、マッチングの目安

- 補充時に CPU 枠が埋まっていれば、2 秒後に元の待機順で再試行し、その間も対人の成立と取消を受け付けます。
- AI の準備（1 回最大 8 秒、失敗時は 2 秒後に 1 回だけ再試行）ができなければ対局を始めず、CPU 枠を返して人を元の待機順へ戻します。準備の時間は持ち時間に含めません。
- ダイアログの「○人が待機中」は、有効な人間の待機数（自分を含む）と今使える CPU 席数の合計です。空なら四人ゲームは 12 人、二人ゲームは 4 人です。CPU 枠の取得に失敗した回は人数を出しません。
- 検索中は「マッチングの目安：あと約○秒」を出します。サーバーが CPU 補充時刻を基準に見積もり、一度出した目安を延ばしません。過ぎたら「引き続き対戦相手を探しています…」と「待機時間：○秒」に変えます。見積もれないときは経過時間を出します。
- 状態の取得は 3 秒ごとです。

- **根拠**: `packages/contexts/matchmaking/src/domain/state.ts:67`、`apps/worker/src/flows/matchmakingRoom/warmup.ts:10`、`packages/contexts/matchmaking/src/use-cases/status.ts:30`、`packages/contexts/matchmaking/src/domain/estimatedMatchAt.ts:3`、`apps/web/src/features/matchmaking/MatchmakingWaitTime.tsx:34`、`apps/web/src/features/matchmaking/useMatchmaking.ts:202`、`docs/specs/matchmaking.md:87`、`docs/specs/matchmaking.md:95`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 人数の照会では CPU 枠を予約しません。

### レートの計算（将棋・リバーシ：Elo）

- 初期値 1500、最初の有効な 5 局が認定戦です。5 局目の保存後にレートを公開します。
- 期待得点 `E = 1 / (1 + 10^((相手 − 本人) / 400))`、更新は `本人 + K × (得点 − E)`。勝ち 1、引き分け 0.5、負け 0 です。
- K は認定中が対人 64・CPU 48、認定後が対人 32・CPU 16 です。5 局目は認定中の K です。
- 対人戦は両者を、CPU 戦は人間だけを更新します。保存時に丸めず、表示で整数に丸めます。
- 将棋の CPU はフミ 1365・ヤリ 1403・ケイ 1488・ギン 1552・リュウ 1778、リバーシはパチ 1297・クルリ 1490・カエシ 1748・セキ 2109・フチ 2385・シメ 2650・クロシロ 3003 です。

- **根拠**: `packages/contexts/rating/src/domain/policy.ts:5`、`packages/contexts/rating/src/domain/elo.ts:11`、`packages/contexts/rating/src/domain/elo.ts:32`、`packages/contexts/matchmaking/src/domain/shogiCpuProfiles.ts:3`、`packages/contexts/matchmaking/src/domain/reversiCpuProfiles.ts:6`、`packages/protocol/src/ratedCpuNames.ts:4`、`docs/shogi-rated-match.md:54`、`docs/reversi-rated-match.md:35`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: CPU の基準レートは CPU 同士の測定による暫定値で、対人の較正は済んでいません（未決を参照）。

### レートの計算（四人将棋・四人リバーシ：OpenSkill）

- OpenSkill 5.0.1 の Plackett–Luce を使います。初期 μ=25、σ=25/3、β=25/6、τ=25/300 です。CPU は固定の参照値（σ=1）を入れ、人間だけを更新します。
- 確定した 1〜4 位（同順位を保つ）だけを使い、石数差の加点はしません。
- 公開レートは `Math.round(1500 + 50 × (μ − 25))` です。認定後は 1 局の公開レートの増減を、CPU 入りで ±24、人間 4 人で ±32 に抑え、抑えた値に合わせた μ を保存します。
- 対象は、シングルス、レート戦の時計、四人将棋は三人攻撃禁止 ON、4 席がそろい、AI の代替手を使っていない局です。

- **根拠**: `packages/contexts/rating/src/domain/skill.ts:6`、`packages/contexts/rating/src/domain/skill.ts:9`、`packages/contexts/rating/src/domain/publicRating.ts:5`、`packages/contexts/rating/src/domain/skillChanges.ts:31`、`packages/contexts/rating/src/domain/skillMatch.ts:19`、`docs/specs/matchmaking.md:157`、`docs/specs/matchmaking.md:166`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: ランクと内部の μ・σ は画面と API に出しません（`docs/specs/matchmaking.md:159`）。

### レート反映の対象外と、保存待ちの台帳

- 開始前の取消・入室失敗、未保存の局、AI の代替手を使った局は認定にもレートにも数えません。代替手の局は結果画面で `excluded`／`ai_fallback` と表示します。
- レートは終局結果の保存が確定してから反映し、再送しても同じ対局は 1 回だけです。将棋・リバーシは棋譜・レート更新・保存待ちの解除を同じ D1 バッチで書きます。
- レート結果が未確定の局は、D1 の保存待ちの台帳（Elo は `elo_rating_pending`、OpenSkill は `skill_rating_pending`）に載ります。台帳に本人の行が 1 つでもある間は、別ゲームを含むすべてのレート戦で新しい検索を断ります（「前局のレート結果を保存中です。少し待ってから再試行してください。」）。
- このときダイアログは検索ボタンの代わりに前局のルームカードを出します。対局中なら「前局は対局中です」と「観戦する」、保存中なら「前局の結果を保存しています」、取得できなければ「状態を確認する」です。保存が終わっても自動で再検索しません。

- **根拠**: `apps/worker/src/adapters/matchmaking/previousMatch.ts:15`、`packages/contexts/matchmaking/src/use-cases/join.ts:62`、`packages/contexts/matchmaking/src/use-cases/previousMatch.ts:18`、`packages/contexts/rating/src/use-cases/eloResult.ts:20`、`apps/worker/src/adapters/rating/eloPublication.ts:43`、`apps/worker/migrations/0058_baseline.sql:191`、`apps/worker/migrations/0058_baseline.sql:598`、`docs/specs/matchmaking.md:57`、`docs/specs/matchmaking.md:59`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 他人の前局情報・参加資格・トークンを出さない決まりです（`docs/specs/matchmaking.md:61`）。

### レート戦の画面

- 未ログイン・ゲストには、同じダイアログで連携案内を出します。「アカウントを連携して、レート戦に挑戦！」と、1500 から 1600 へ 1 秒ごとに増える見本のレート、「Googleで続ける」「Discordで続ける」です。認証後は同じゲームのダイアログへ戻り、検索は自動で始めません。
- 登録者には現在のレートか認定の進捗を出し、「対戦相手を探す」で検索します。検索中に閉じると取消を確かめ、その間に成立したら自動で入室します。
- カウントダウンの 5 秒間に対局者を紹介する帯を出します。各帯は、アイコン、名前、`@ID`、成立時に固定した対局前レート（認定前は「認定中」）、通算成績（四人ゲームは「128戦 32優勝」、二人ゲームは「128戦 72勝」）です。CPU は ID と成績を「—」にします。
- 終局画面では名前の右に更新後のレートと増減を出します。認定中の本人には進捗、相手には「認定中」、CPU には基準レートです。5 局目には初回レートと「認定完了」です。
- 「もう一度マッチング」は旧席の退室が成功してから新しい検索を 1 回だけ始めます。
- プレイヤー情報と棋譜には、成立時の対局前レートを出します。通常ルームと大会では出しません。

- **根拠**: `apps/web/src/features/matchmaking/RatedMatchmakingDialog.tsx:215`、`apps/web/src/features/matchmaking/RatingGrowthPreview.tsx:18`、`apps/web/src/features/room/RatedMatchStartCountdown.tsx:1`、`apps/web/src/features/matchmaking/useRatingResult.ts:26`、`docs/specs/matchmaking.md:39`、`docs/specs/matchmaking.md:105`、`docs/specs/matchmaking.md:107`、`docs/specs/matchmaking.md:142`、`docs/specs/matchmaking.md:161`

- **区分**: TetraBoard 固有（連携案内は Tetra 共通候補（認証））

- **引き継ぎの注意**: 「対人戦の経験有無」を示す補足ラベルはどこにも出さない決まりです（`docs/specs/matchmaking.md:71`）。

### 旧ランダムマッチ（四人リバーシ）

- 旧ランダムマッチの新規受付は終了しています。`?rated=1` のない四人リバーシの API は旧待機列（キー `four-reversi:singles:v2:180000:0:casual-v1`）を指し、成立済みの割当の復旧だけに使います。
- 旧ランダムマッチの局は「通常対局」として表示し、戦績では開始時の参加者で対人戦・CPU 戦に分けます。

- **根拠**: `apps/worker/src/routes/matchmaking.ts:56`、`apps/worker/src/adapters/matchmaking/runtime.ts:22`、`packages/contexts/matchmaking/src/use-cases/join.ts:19`、`packages/protocol/src/matchmaking.ts:4`、`docs/specs/matchmaking.md:184`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 新しい実装では持ち込まなくてよい候補です（見直し候補）。過去の棋譜と戦績は引き継ぎます。

## 記録

### 終局の保存

- 導入後に始まった全ゲームの対局を、ゲストだけの対局も含めて終局時に保存します。人間全員が抜けて未決着で打ち切った局は保存しません。四人将棋シングルスは生存する人間が 0 人で終局するので保存します。
- 保存するのは、開始・終了日時、部屋番号、ゲーム・モード・時間設定、開始時の参加者（名前、色または方向、席順、人間／CPU、CPU レベル、内部アカウント ID）、結果、最終盤面、脱落理由、棋譜です。将棋は規則の版、初期化情報、連番のイベント、方向別の撃破数も持ちます。参加資格とチャットは保存しません。
- 終局と同時に保存待ちを部屋の Durable Object に永続化し、D1 への保存に失敗したら 5 秒後に再送します。部屋が閉じても番号が再利用されても残し、同じ対局の再送で重複や上書きを起こしません。
- 履歴に保存期限はなく、期限での削除はしません。退会時の名前・参照の除去は [account-auth.md](account-auth.md) の担当です。

- **根拠**: `apps/worker/src/adapters/room/roomJobs.ts:82`、`apps/worker/src/flows/matchSave/snapshot.ts:1`、`apps/worker/src/flows/matchSave/validation.ts:1`、`docs/specs/room.md:68`、`README.md:413`、`README.md:414`、`README.md:415`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 時間設定が不明な旧棋譜は保存・公開の対象外です（`README.md:414`）。アカウント、レート、戦績、棋譜を失う変更をしない決まりがあります（`CLAUDE.md` の「いま進めていること」）。

### 対局種別

- 「レート戦」「大会戦」「通常対局」「種別不明」の 4 つです。保存済みの棋譜 JSON にレートの記録（`fourReversiRating`、`fourShogiRating`、`rating` のどれか）があればレート戦、大会の台帳（`tournament_matches`）にあれば大会戦、両方なら種別不明です。
- 認定戦・CPU 補充局・AI の代替手で対象外になった局もレート戦です。通常ルームの CPU 戦と旧ランダムマッチは通常対局です。
- ラベルは青系（レート戦）・紫系（大会戦）・グレー系（通常対局）の淡い背景の文字付きで、ルームカード、最近の対局、棋譜カード、保存棋譜の操作欄に出します。

- **根拠**: `apps/worker/src/adapters/record/matchKinds.ts:3`、`apps/worker/src/adapters/record/matchKinds.ts:11`、`packages/protocol/src/matchKinds.ts:8`、`README.md:466`、`README.md:472`、`README.md:473`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 種別を判定するために棋譜 JSON や結果を書き換えません。

### 本人の対局履歴と絞り込み

- `/account` の棋譜欄に、本人がアカウントで参加した対局と、結果から本人へ引き継いだゲスト対局を、開始日時の新しい順（同時刻は対局 UUID の降順）で 20 件ずつ出します。観戦と未引き継ぎのゲスト対局は含めません。
- 絞り込みは「すべて／レート戦／対人戦／CPU戦」です。対人戦はレート戦以外で開始時の定員全員が人間（ゲスト・大会戦を含む）、CPU 戦はレート戦以外で CPU が 1 人以上の対局です。分類できない旧記録は「すべて」だけに入ります。
- 0 件の文言は「この条件に一致する棋譜はありません。」、レート戦のないゲーム・モードでは「このゲーム・モードにはレート戦がありません。」、「すべて」の 0 件は「まだ対局履歴がありません。」です。
- 名前とアイコンは取得時の現在のプロフィールを使い、未引き継ぎのゲストと CPU は開始時の名前です。
- 未ログインは 401「ログインしてください。」です。

- **根拠**: `apps/worker/src/routes/matchRoutes.ts:16`、`apps/worker/src/adapters/record/matchKinds.ts:17`、`apps/worker/src/adapters/record/matchReadStore.ts:27`、`packages/contexts/record/src/use-cases/readMatches.ts:57`、`packages/protocol/src/matches.ts:234`、`README.md:416`、`README.md:418`、`README.md:423`、`README.md:431`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 他人の公開プレイヤーページの対局一覧（`/players/:profileId/matches`、最大 20 件）は `docs/specs/player-card.md` の担当です。

### 最近の対局と公開棋譜

- ゲーム別ロビーはそのゲームの保存済み終局、総合ロビーは全ゲームを横断して、最新 20 件を返します（ゲーム別ロビーの画面は先頭 3 件を出します）。未終局・保存途中は出しません。
- 「対人戦のみ」で、開始時の参加者全員が人間（ゲスト含む）の対局に絞ります。
- 日時は 1 時間以内なら「〇分前」、24 時間以内なら「〇時間前」、それより前と未来は年月日・時分です。1 分ごとに更新します。
- 取得は表示時と「更新」だけで、自動更新はしません。
- 公開棋譜 `/matches/:matchId` は未ログインでも誰でも見られます。最終局面（または掲示板で指定した局面）から表示し、リバーシは黒、将棋は南を手前にします。参加・ルーム通信・チャットはしません。検索の対象外です。

- **根拠**: `apps/worker/src/routes/publicMatchRoutes.ts:15`、`apps/worker/src/routes/publicMatchRoutes.ts:46`、`apps/worker/src/routes/generalLobbyRoutes.ts:62`、`apps/worker/src/adapters/record/lobbyMatchesQuery.ts:9`、`apps/worker/src/adapters/record/matchReadStore.ts:54`、`apps/web/src/features/matches/matchDatePresentation.ts:10`、`README.md:435`、`README.md:436`、`README.md:438`、`README.md:441`、`README.md:442`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: すべての対局が公開対象です。作成時の案内文で利用者に伝えています。

### 保存棋譜の閲覧（リプレイ）

- 本人用 `/account/matches/:matchId` は本人の対局と引き継いだ対局だけです。他人の対局と存在しない対局は同じ「閲覧不可」の案内です。
- 将棋の棋譜は 100 イベントずつ取り、対局 ID・規則の版・初期化情報・総件数・連番を確かめてエンジンで再生します。再生した最終状態が保存値と一致しなければ閲覧を始めません。
- 局面の操作はブラウザ内だけで行い、部屋が閉じた後や番号の再利用後も見られます。
- 通常ルームと同じレイアウトで、前後ボタンと局面の Select、「結果」、回転を出します。チャットは「棋譜閲覧ではチャットを利用できません。」です。
- 将棋の棋譜表記は「1: ▲7六歩」（将棋）、「1: 南5六歩」（四人将棋）の形です。

- **根拠**: `apps/worker/src/routes/matchRoutes.ts:46`、`apps/worker/src/routes/matchRoutes.ts:73`、`apps/worker/src/routes/publicMatchRoutes.ts:71`、`apps/worker/src/adapters/record/shogiMatchStore.ts:1`、`apps/web/src/features/room/MatchReplayPage.tsx:1`、`README.md:448`、`README.md:452`、`README.md:454`、`README.md:462`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 表記の細則は [games.md](games.md) の担当です。

### 戦績

- `/account` で、ゲーム・モード別に、本人がアカウントで参加したか引き継いだ、D1 に保存済みの対局を集計します。
- 対象は、開始時の参加者全員が人間の対局（相手のゲストも人間）と、レート戦（CPU 補充・認定戦・AI 代替手の局も 1 局）です。通常ルームの CPU 戦と CPU 入りの旧ランダムマッチは対象外です。
- シングルスは対局数と 1〜4 位の数・率、四人将棋シングルスは完全優勝数・撃破数・撃破率も出します。ダブルスと二人ゲームは対局数と勝ち・負けの数・率で、引き分けは分母にだけ入ります。
- 率は小数第 4 位を四捨五入し、`.000`、`.333`、`1.000` の形で出します。
- 撃破は受理された着手で新たに詰んだ相手 1 人につき 1 です。投了・退室・時間切れ・通信切れ・合法手なしとダブルスは数えません。

- **根拠**: `apps/worker/src/routes/statsRoutes.ts:7`、`apps/worker/src/adapters/record/stats.ts:51`、`apps/worker/src/adapters/record/matchOutcomes.ts:1`、`packages/contexts/record/src/domain/accountStats.ts:14`、`README.md:478`、`README.md:479`、`README.md:481`、`README.md:482`、`README.md:485`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 戦績・ランキング・バッジは同じ集計条件を共有します。保存済みの記録から取得時に集計するので、条件を変えても DB の移行は要りません（`README.md:412`）。

### 四人将棋シングルスの戦法別戦績

- 16 戦法のカードを横一列に並べます。本人の確定着手で不成立から成立した戦法を、対人シングルスとレート戦（CPU 補充を含む）で記録します。
- 未経験は「???」で押せません。経験済みはダイアログで使用対局数と 1〜4 位の数・率を出します（分母はその戦法の使用対局数）。
- 1 局で同じ戦法は 1 回だけ数えます。記録のない過去局は棋譜から補いません。

- **根拠**: `apps/worker/src/routes/formationStatsRoutes.ts:7`、`apps/worker/src/adapters/record/formationStats.ts:13`、`apps/worker/src/adapters/record/shogiFormationUsage.ts:1`、`README.md:490`、`README.md:491`、`README.md:493`、`README.md:494`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 戦法の成立判定は [games.md](games.md) の担当です。

### ランキング

- 各ロビーのランキングは、そのゲームの保存済み対局だけを全期間で集計します。未ログインでも見られます。
- 件数ランキングは、シングルスの優勝数（同率優勝も加算）、ダブルスと二人ゲームの勝利数、対局数、四人将棋シングルスの撃破数です。1 回・1 局・1 人以上の人だけ載せます。
- 掲載するのは、プロフィール設定済みで、ゲストなら名前を本人が設定済み（`guestNameCustomized=1`）のアカウントです。統合済みのゲストは外します。四人ゲームの件数ランキングは退会者も外します。
- レートランキングは対応 4 ゲームのシングルスだけで、認定 5 局を終えたプロフィール設定済みの登録者の最新レートです。ゲスト・退会者・統合済みは外します。
- 値の降順で、同数は同順位、次の順位を人数分飛ばします。同順位の中は公開 ID（`username`）の昇順で、最大 10 人（ロビーの初期表示は 3 人）です。
- 768px 以上ではレートと優勝数（二人ゲームは勝利数）を 10 秒ごとに自動で切り替えます。

- **根拠**: `apps/worker/src/routes/rankingRoutes.ts:18`、`apps/worker/src/routes/rankingRoutes.ts:33`、`apps/worker/src/adapters/rating/rankingReaders.ts:77`、`apps/worker/src/adapters/rating/rankingReaders.ts:132`、`apps/worker/src/adapters/rating/reader.ts:97`、`packages/contexts/rating/src/domain/publicRating.ts:15`、`apps/web/src/features/lobby/useRankingRotation.ts:48`、`README.md:528`、`README.md:533`、`README.md:534`、`README.md:535`、`README.md:536`

- **区分**: TetraBoard 固有

- **引き継ぎの注意**: 内部アカウント ID と棋譜はランキングで出しません（`README.md:537`）。

### バッジ

| バッジ | 対象ゲーム | 星 1 | 星 2 | 星 3 |
| --- | --- | --- | --- | --- |
| 対局数 | 四人リバーシ・四人将棋 | 5 局 | 20 局 | 100 局 |
| 優勝数 | 四人リバーシ・四人将棋 | 3 回 | 15 回 | 50 回 |
| 撃破数 | 四人将棋 | 3 人 | 15 人 | 50 人 |
| 完全優勝 | 四人将棋 | 1 回 | 2 回 | 3 回 |

- 登録者とゲストアカウントに、ゲーム別のシングルス戦績（対人戦とレート戦）から判定します。ダブルス・通常ルームの CPU 戦・観戦・未終局は対象外です。
- 種類ごとに達成済みの最高の星を 1 枚出します。星 3 は画像に累計を重ね、獲得後も数字が増えます。
- マイページには未獲得も「未獲得」で出し、現在値と次の目標を出します。プレイヤー情報カードには獲得済みの画像だけを 56px で並べます。

- **根拠**: `packages/protocol/src/badges.ts:19`、`packages/protocol/src/badges.ts:65`、`packages/contexts/record/src/domain/badges.ts:10`、`apps/worker/src/adapters/record/badgeAwards.ts:18`、`README.md:499`、`README.md:508`、`README.md:509`、`README.md:510`

- **区分**: TetraBoard 固有（獲得通知の仕組みは Tetra 共通候補（通知））

- **引き継ぎの注意**: 過去の記録にない撃破情報などは補いません（`README.md:511`）。

### バッジの獲得通知

- 星 1 の初獲得と星 2・星 3 への昇格を、画像付きの toast で知らせます。星 3 以降の累計の増加は知らせません。
- 対局結果、本人の索引、取得イベントを D1 へ一緒に保存し、戦績に反映されてから知らせます。
- 画面は表示中に 5 秒ごとに未表示の通知を取りに行きます（claim）。取得権は 15 秒で、複数タブ・端末で共有します。表示を始めたら表示済み（shown）を記録します。
- toast は 5 秒で閉じ、ホバー・フォーカス・非表示の間は止めます。同じ対局の複数のバッジは「バッジをN個獲得・更新しました！」にまとめます。
- 未表示の通知に期限はありません。通信断による再通知は許し、厳密な「必ず 1 回」は保証しません。

- **根拠**: `apps/worker/src/routes/badgeNotificationRoutes.ts:29`、`apps/worker/src/routes/badgeNotificationRoutes.ts:42`、`packages/contexts/record/src/use-cases/badgeNotifications.ts:22`、`apps/worker/src/flows/matchSave/badges.ts:4`、`apps/web/src/features/badges/BadgeNotificationProvider.tsx:105`、`apps/web/src/features/badges/BadgeNotificationProvider.tsx:119`、`README.md:515`、`README.md:516`、`README.md:518`、`README.md:521`、`README.md:522`

- **区分**: Tetra 共通候補（通知：取得権付きの未表示通知と toast）

- **引き継ぎの注意**: ログアウトやアカウント切替で画面内の通知を直ちに消し、古い応答を反映しません（`README.md:523`）。

## 食い違い・未決・見直し候補

### docs と実装の食い違い

- README の「MVPに含めないもの」に「レーティング」「他プレイヤーの戦績閲覧」が残っていますが、レート戦と公開プレイヤーページは実装済みです。docs: `README.md:711`、`README.md:712`。実装: `apps/worker/src/routes/rankingRoutes.ts:18`、`apps/worker/src/routes/playerProfileRoutes.ts:133`。
- 四人将棋・リバーシのレート戦の文書は「導入案」「開発環境」「公開β」「本番公開には承認が必要」と書いていますが、本番構成ではすでに有効です。docs: `docs/four-shogi-rated-match.md:1`、`docs/four-shogi-rated-match.md:52`、`docs/reversi-rated-match.md:44`、`docs/specs/matchmaking.md:67`。実装: `apps/worker/wrangler.jsonc:85`、`apps/worker/wrangler.jsonc:86`。
- 「操作のないまま 24 時間たったルームは閉じる」とありますが、対局中のレート戦の部屋はこの判定から外れます。docs: `docs/specs/room.md:48`、`docs/specs/room.md:131`。実装: `apps/worker/src/adapters/room/games/shogi/cpuAdapter.ts:75`、`apps/worker/src/adapters/room/games/four-reversi/cpuAdapter.ts:86`。
- 待機中に CPU を足す確認の注意文は「CPUを含んだ対局は、戦績に反映されません。」ですが、レート戦の CPU 補充局は戦績に入ります（通常ルームの話としては正しい）。docs: `docs/specs/room.md:124`。実装: `README.md:479` の集計条件（`apps/worker/src/adapters/record/matchOutcomes.ts:1`）。文言の範囲が読み手に伝わるか未確認です。
- リンク切れ: `docs/specs/matchmaking.md:152` の `../player-card.md` は存在しません（実体は `docs/specs/player-card.md:1`）。`docs/specs/room.md:312` の `../../README.md#アカウント削除` の見出しは README になく、`docs/specs/privacy.md:39` にあります。
- README は「ルーム番号で参加」の入口を置かないとしつつ、ゲストのアイコン選択の対象に「番号」からの参加を挙げています。画面には題名の文言だけが残っています。docs: `README.md:99`、`README.md:327`。実装: `apps/web/src/features/lobby/RoomEntryDialog.tsx:94`。

### 未決

- レート戦の CPU 基準レートは CPU 同士の暫定値で、対人の較正が済んでいません。将棋: `docs/shogi-rated-match.md:154`。リバーシ: `docs/reversi-rated-match.md:48`。
- 四人将棋の最強枠（65,536、カコイ）の本番採用は「人間との混在対局とクラウドでの応答時間を確認して決める」とされていますが、実装では候補に入っています。docs: `docs/four-shogi-rated-match.md:88`。実装: `packages/contexts/matchmaking/src/domain/fourShogiSelection.ts:22`。採用が決まったかどうかは未確認です。
- 依頼文にある「ルームの公開／非公開」は実装になく、仕様は「設けない」です（`docs/specs/room.md:120`）。新しい作りで非公開ルームを持つかは未決です。

### 見直し候補

- CPU 枠の Durable Object は部屋ごとの解放済み番号（`released:<部屋番号>`）を消さずに持ち続けます。部屋番号は 10 万通りなので上限はありますが、片付けの処理はありません（`apps/worker/src/durableObjects/cpuCapacity.ts:14`、`apps/worker/src/durableObjects/cpuCapacity.ts:58`）。
- 二人ゲームの件数ランキングは退会者（`deleted_accounts`）を外す条件がなく、四人ゲームの件数ランキングと条件がそろっていません。退会時に `user` の行が消えるかどうかで実害の有無が変わり、未確認です（`apps/worker/src/adapters/rating/rankingReaders.ts:78`、`apps/worker/src/adapters/rating/rankingReaders.ts:132`）。
- ルーム作成とルームの WebSocket 接続に回数・数の制限がありません（`apps/worker/src/flows/roomEntry.ts:71`、`apps/worker/src/durableObjects/gameRoom/fetch.ts:34`）。Cloudflare 側の制限の有無は未確認です。
- 旧ランダムマッチの待機列と API の分岐（`?rated=1` の有無）が残っています。成立済みの割当の復旧が不要になっていれば、作り直しで持ち込まない候補です（`apps/worker/src/routes/matchmaking.ts:56`、`apps/worker/src/adapters/matchmaking/runtime.ts:16`）。
- 待機列のキーに旧時計の値が残っています（将棋 `shogi:300000:30000:rated-v1`、リバーシ `reversi:180000:0:rated-v1`）。復旧のために意図して保っていますが、名前と実際の時計が食い違います（`packages/protocol/src/matchmaking.ts:16`、`packages/protocol/src/matchmaking.ts:32`）。
- 四人リバーシのレート要約に旧 Worker の `humanPlayed` を読み捨てる互換が残っています（`packages/protocol/src/matchmaking.ts:66`）。
