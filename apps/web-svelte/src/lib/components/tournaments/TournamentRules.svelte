<script lang="ts">
  import Card from "../ui/Card.svelte";
  import {
    tournamentRulesSummary,
    tournamentTimeDescription,
    type TournamentSettings,
  } from "@tetraboard/protocol";
  import { fourShogiRulesPath, gameCatalog } from "@tetraboard/protocol/games";
  let { settings, description }: { settings: TournamentSettings; description: string } =
    $props();
</script>

<Card wrapContent={false} class="gap-5">
  <h2 class="text-lg font-bold">大会ルール</h2>
  {#if description}
    <p class="whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed text-ink-secondary">
      {description}
    </p>
  {/if}
  <div class="grid gap-5 md:grid-cols-[1fr_1fr]">
    <div class="space-y-4 text-sm leading-relaxed text-ink-secondary">
      <p>{tournamentRulesSummary}</p>
      <dl class="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2">
        <dt class="text-muted">対局形式</dt>
        <dd>{gameCatalog[settings.game].name}・シングルス（人間4人）</dd>
        <dt class="text-muted">時間設定</dt>
        <dd>{tournamentTimeDescription(settings)}</dd>
        {#if settings.game === "four-shogi"}
          <dt class="text-muted">三人攻撃禁止</dt>
          <dd>{settings.threePlayerAttackProhibited ? "ON" : "OFF"}</dd>
        {/if}
        <dt class="text-muted">参加条件</dt>
        <dd>登録済み・エントリー済みのユーザー</dd>
      </dl>
      <p>
        途中参加・途中退出ができます。CPU補充はありません。大会の「対局する」から始まった対局だけが得点対象です。
      </p>
    </div>
    <div>
      <h3 class="mb-3 text-sm font-bold">1局ごとの勝ち点</h3>
      <div class="grid grid-cols-4 gap-2">
        {#each [4, 2, 1, 0] as point, index}
          <div
            class={`rounded-control border border-solid p-3 text-center ${index === 0 ? "border-lobby-play-line bg-surface-muted" : "border-line"}`}
          >
            <span class="text-xs text-muted">
              {index === 0 ? "優勝" : `${index + 1}位`}
            </span>
            <strong class="mt-1 block text-xl">
              {point}
              <span class="ml-0.5 text-xs font-normal">点</span>
            </strong>
          </div>
        {/each}
      </div>
      <h3 class="mt-5 mb-2 text-sm font-bold">勝ち点が同じ場合</h3>
      <ol class="m-0 space-y-1 pl-5 text-sm text-ink-secondary">
        {#if settings.game === "four-shogi"}<li>撃破数が多いプレイヤー</li>{/if}
        <li>平均順位がよいプレイヤー（数値が小さい）</li>
        <li>すべて同じ場合は同順位</li>
      </ol>
    </div>
  </div>
  <details class="border-t border-solid border-line pt-4 text-sm text-ink-secondary">
    <summary class="min-h-8 cursor-pointer font-semibold text-brand">
      同順位・引き分け・終了時刻について
    </summary>
    <ul class="mt-3 space-y-2 pl-5 leading-relaxed">
      <li>
        大会では合意による引き分けは使いません。各ゲームのルールで決まる同順位は、占める順位の点を均等配分します。全員引き分けなら各1.75点、2人が同時に下位へ脱落した場合は各0.5点です。
      </li>
      <li>平均順位は表示上の丸め値ではなく、丸める前の値で比較します。</li>
      {#if settings.game === "four-shogi"}
        <li>
          撃破は着手で相手を詰ませた場合に数えます。投了・時間切れ・通信切れなどは含めません。
        </li>
      {/if}
      <li>
        開催時間内に開始した大会対局は、終了時刻を過ぎても最後まで得点対象です。終了時刻以降は新しい大会対局を開始できません。
      </li>
      <li>
        すべての対象対局の終了と結果保存を待って順位を確定します。同率優勝は全員を表彰し、有効対局が0局なら表彰しません。
      </li>
    </ul>
  </details>
  {#if settings.game === "four-shogi"}
    <a href={fourShogiRulesPath} class="self-start text-sm font-semibold text-brand underline">
      四人将棋のルールを見る
    </a>
  {/if}
</Card>
