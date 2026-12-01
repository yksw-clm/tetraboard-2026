---
name: codex-delegate
description: TetraBoard で、開発者が選んだ設計者が別セッションの Codex に実装を任せ、差分をレビューして PR にする手順。Notion のタスクを実装に回すとき、Codex に修正や追加レビューを頼むときに使う。
---

# Codex への実装の委任

設計者が設計とレビューを受け持ち、実装は別セッションの Codex に任せる。実装者は worktree 内のファイルを変更し、設計者が commit、push、PR 作成を行う。

## 設計者のモデルを決める

- 設計者を起動する前に、使う AI モデルを必ず開発者本人に確認する。そのタスクで開発者が明示した選択は確認済みとする。
- Claude Code の利用枠に余裕がある場合は、Claude Opus 5.5 を推奨する。
- Codex の利用枠のリセットが近く、利用枠がまだ残っている場合、またはリセットの有効期限が近く、まだそのリセットを使っていない場合は、Codex GPT-6.2 Astra High を推奨する。
- 利用枠や期限が分からない場合は、開発者に状況を確認する。

試運転（TB-18、2026-11-14、codex-cli 0.162.1）で確かめたこと:

- 下の `codex exec` のコマンドは、承認を求めて止まることなく最後まで動いた。Codex は依頼文に書いた lint と整形のコマンドを自分で実行し、対象のファイルだけを変更し、commit はしなかった。
- 書き込めるのは、worktree、`/tmp`、`$TMPDIR` だけである。
- Bun のコマンドは `mise exec --` を付けて実行する。付けないと、手元の古い Bun が使われて型チェックが失敗する。依頼文に書くコマンドにも付ける。

- サンドボックスの中では localhost のポートを開けないため、Worker の統合テスト（Miniflare）を含む `bun run check` は一度失敗する。Codex は権限を上げて再実行し、成功させた（TB-20、TB-32）。設計者も worktree で check を実行する。

- 直しを頼むときは、前の会話を引き継いで `codex exec resume <セッション ID>` で再開する（TB-40 で確認）。セッション ID は最初の実行のログの冒頭（`session id:`）にある。`resume` は `-C` と `-s` を受け付けないので、worktree に移ってから実行する。

## 始める前に

- Notion のタスクが Todo で、本文に設計と受け入れ条件がある（[notion-tasks](../notion-tasks/SKILL.md)）。未決が残っていれば、先に開発者へ確認する。
- フェーズの設計が開発者に承認されている。
- 同時に動かすのは 2 本まで。触るファイルが重なるタスクは並べない。`packages/protocol` と DB スキーマを変えるタスクは 1 本ずつ進める。

## 手順

1. **Notion を In Progress にする。**

2. **worktree を作る。** 置き場所はリポジトリの外にする。

   ```sh
   git fetch origin develop
   git worktree add ../tetraboard-2026-wt/tb-123 -b feat/tb-123-short-name refs/remotes/origin/develop
   (cd ../tetraboard-2026-wt/tb-123 && mise exec -- bun install --frozen-lockfile)
   ```

   依存は Codex を呼ぶ前に入れておく。Codex には `bun install` を実行させない。

3. **依頼文を書く。** リポジトリの外の一時ファイルに書く。Notion の本文を写すのではなく、Codex がこの文だけで作業できるように書き直す。入れる内容は次のとおり。
   - タスク ID と目的（なぜ必要か）。
   - 変更してよい範囲（パッケージ、ディレクトリ）と、触ってはいけない範囲。
   - 受け入れ条件。足すべきテストと、通すべきコマンド（`bun run check`）。
   - 守ること: commit、push、PR 作成をしない。依存を足さない。仕様にない振る舞いを推測で足さない。迷ったら実装せず、最後の報告に疑問として書く。
   - 最後に報告すること: 変えたファイル、実行したコマンドと結果、未解決の疑問。

4. **Codex を呼ぶ。** 数分以上かかるので、バックグラウンドで実行する。

   ```sh
   codex exec -C ../tetraboard-2026-wt/tb-123 -s workspace-write -o /path/to/report.md - < /path/to/brief.md
   ```

5. **差分をレビューする。** Codex の報告は主張であり、確認結果ではない。自分で確かめる。
   - `git -C <worktree> status` と `git -C <worktree> diff` を読む。範囲外のファイルが変わっていないか見る。
   - 受け入れ条件を 1 つずつ照合する。
   - 仕様にない振る舞いが足されていないか、依存の向きを破っていないか、テストが振る舞いを確かめているかを見る。
   - worktree で `mise exec -- bun run check` を実行する。

6. **直しが必要なら Codex に戻す。** 指摘を具体的に書いて、同じ会話を再開する。

   ```sh
   cd ../tetraboard-2026-wt/tb-123 && codex exec resume -o /path/to/report2.md <セッション ID> - < /path/to/fix.md
   ```

   小さな直しでも、実装コードは自分で書かない。3 往復しても受け入れ条件を満たさないときは、設計か依頼文に問題があるとみて、タスクの本文を見直す。

7. **コミットして PR を作る。** コミットと PR の形は AGENTS.md に従う。PR 本文には、検証対象のコミット、確認の結果、未確認事項を書く。

8. **Notion を In Review にし、PR の URL を入れる。** 開発者に、何を変えたか、何を確かめたか、何が未確認かを報告する。

9. **マージする。** 開発者の承認と GitHub CI の成功を確かめてから、スカッシュマージする。件名は PR タイトルに PR 番号を付けたものにする。`--match-head-commit` には完全なコミット ID を渡す（短縮形は拒否される）。

   ```sh
   SHA=$(gh pr view 123 --json headRefOid --jq .headRefOid)
   gh pr merge 123 --squash --match-head-commit "$SHA" \
     --subject "feat: 日本語の説明（TB-123） (#123)"
   ```

10. **マージを確認して関連セッションと worktree を破棄する。** GitHub で PR が `MERGED` になったことを確認し、Notion を Done にする。対象の worktree の HEAD がマージされた PR の head と一致し、未コミットの変更や未追跡の作業ファイルがないことを確かめてから、設計・実装・レビューで使ったセッションを終了して worktree を削除する。

    Orca 管理下では `orca-cli` の手順で対象の worktree ID を指定し、`orca worktree rm` で関連セッションごと削除する。ほかの worktree は `git worktree remove` を使う。作業ブランチも片づけ、`git worktree list` と、Orca を使った場合は Orca の一覧で対象の worktree とセッションが消えたことを確認する。

## 追加レビューを頼むとき

次のいずれかに当たる PR は、開発者へ出す前に Codex のレビューも取る。指摘は自分で妥当性を判断し、採否を PR 本文に書く。

- DB スキーマ、migration、Durable Object の保存形式を変える。
- 認証、セッション、退会、ゲスト統合に触る。
- `packages/protocol` の契約を変える。
- 本番データの移行を含む。

```sh
cd ../tetraboard-2026-wt/tb-123 && codex exec review --base origin/develop
```
