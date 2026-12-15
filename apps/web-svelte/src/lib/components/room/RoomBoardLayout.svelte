<script lang="ts">
  import type { Snippet } from "svelte";
  import RoomBoardGroup from "#lib/board/RoomBoardGroup.svelte";
  let { children, hasNotice = false }: { children: Snippet; hasNotice?: boolean } = $props();
</script>

<RoomBoardGroup
  {hasNotice}
  class={[
    "group/board-layout [--board-notice-space:0px] [--player-height:60px] [@media(max-width:767px)]:[--player-height:48px] [--seat-width:clamp(168px,23cqw,280px)] [--board-size:max(var(--board-min-size,160px),min(640px,calc(100cqw_-_2_*_var(--seat-width)_-_16px),calc(100cqh_-_2_*_var(--player-height)_-_32px_-_var(--board-status-space,0px)_-_var(--board-notice-space))))] grid w-full min-h-full py-2 px-0 grid-cols-[var(--seat-width)_var(--board-size)_var(--seat-width)] grid-rows-[var(--player-height)_var(--board-size)_var(--player-height)] [grid-template-areas:'._top_.'_'left_board_right'_'._bottom_.'] gap-2 content-center justify-center items-center relative [@media(max-width:767px)]:[--board-size:max(0px,min(100cqw,calc(100cqh_-_2_*_var(--player-height)_-_4px_-_var(--board-notice-space))))] [@media(max-width:767px)]:[--seat-width:100%] [@media(max-width:767px)]:grid-cols-2 [@media(max-width:767px)]:grid-rows-[var(--player-height)_auto_var(--player-height)] [@media(max-width:767px)]:[grid-template-areas:'left_top'_'board_board'_'bottom_right'] [@media(max-width:767px)]:gap-[2px] [@media(max-width:767px)]:content-start [@media(max-width:767px)]:p-0",
    hasNotice && "[@media(max-width:767px)]:[--board-notice-space:17px]",
  ]}
>
  {@render children()}
</RoomBoardGroup>
