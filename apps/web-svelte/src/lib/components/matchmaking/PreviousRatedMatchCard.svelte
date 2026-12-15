<script lang="ts">
  import type { MatchmakingState } from "@tetraboard/protocol";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import Button from "../ui/Button.svelte";
  import LobbyBoardPreview from "../lobby/LobbyBoardPreview.svelte";
  let {
    previous,
    refresh,
  }: { previous: NonNullable<MatchmakingState["previousMatch"]>; refresh: () => void } = $props();
  const room = $derived(previous.room);
  const playing = $derived(previous.phase === "playing");
</script>

<div
  class="card card--default rounded-panel border border-solid border-line bg-white text-ink shadow-panel p-5 gap-3"
>
  <div class="flex items-center gap-3">
    <LobbyBoardPreview game={previous.game} compact class="!w-11 !rotate-0 !shadow-none" />
    <div class="min-w-0 flex-1">
      <p class="text-sm font-bold text-muted">
        {gameCatalog[previous.game].name}のレート戦
      </p>
      <h3 class="text-base font-bold wrap-anywhere">
        {room
          ? room.matchSequence === undefined
            ? "レート戦"
            : `レート戦 #${room.matchSequence}`
          : "前局のルーム"}
      </h3>
    </div>
    {#if room}
      <span
        class="rounded-full bg-surface-hover px-2 py-1 text-xs font-bold text-muted tabular-nums"
      >
        #{room.id}
      </span>
    {/if}
  </div>
  <p role="status" class="text-sm font-bold text-muted">
    {playing
      ? "前局は対局中です"
      : previous.phase === "matched"
        ? "開始待ちの対局があります"
        : previous.phase === "saving"
          ? "前局の結果を保存しています"
          : "前局の状況を確認できません"}
  </p>
  <p class="text-sm leading-relaxed text-muted">
    前局が終了し、レート結果が保存されるまで、すべてのゲームで次のレート戦を探せません。
  </p>
  {#if room}
    <p class="text-sm">
      人間{room.humanCount}人・CPU{room.cpuCount}人
    </p>
  {/if}

  {#if playing && room}
    <Button href={`/rooms/${room.id}?invite=${room.instanceId}&watch=1`}>観戦する</Button>
  {:else if previous.phase === "matched"}
    <Button href={`${gameCatalog[previous.game].lobbyPath}?matchmaking=1`}>対局に戻る</Button>
  {:else if previous.phase === "unavailable"}
    <Button appearance="secondary" onclick={refresh}>状態を確認する</Button>
  {/if}
</div>
