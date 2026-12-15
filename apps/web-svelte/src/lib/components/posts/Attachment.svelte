<script lang="ts">
  import type { BoardAttachment } from "@tetraboard/protocol/board";
  import { near, type Media } from "./media.ts";
  let { media, attachment }: { media: Media; attachment: BoardAttachment } = $props();
  let nearby = $state(false);
  const selected = $derived(
    nearby
      ? Promise.all([media.attachment(attachment.matchId), import("./Position.svelte")])
          .then(([data, { default: Position }]) => ({
            pos: data.frameAt(attachment.position),
            Position,
          }))
          .catch(() => null)
      : undefined,
  );
</script>

{#snippet loading()}
  <div role="status" aria-label="棋譜を読み込んでいます" class="grid gap-2">
    <div class="aspect-square rounded-control bg-surface-muted"></div>
    <div class="h-5"></div>
  </div>
{/snippet}
<div
  use:near={() => (nearby = true)}
  class="w-full max-w-full [@media(min-width:768px)]:w-96 grid gap-2"
>
  {#if selected}
    {#await selected}
      {@render loading()}
    {:then result}
      {#if result?.pos}
        {@const { pos, Position } = result}
        <Position {pos} />
        <a
          href="/matches/{attachment.matchId}?position={attachment.position}"
          class="relative z-10 w-fit text-sm text-brand underline underline-offset-2"
        >
          {pos.frame.label}
        </a>
      {:else}<p class="text-sm text-muted">棋譜を表示できません。</p>{/if}
    {/await}
  {:else}{@render loading()}{/if}
</div>
