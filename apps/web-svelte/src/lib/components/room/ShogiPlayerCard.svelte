<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type { Side } from "@tetraboard/four-shogi";
  import type { FourShogiPublicState, ShogiPublicState } from "@tetraboard/protocol";
  import PlayerCardView from "./PlayerCardView.svelte";
  import { shogiPlayerRank } from "./presentation.ts";
  const names = { south: "南", north: "北", east: "東", west: "西" };
  let {
    side,
    state,
    ...props
  }: Omit<ComponentProps<typeof PlayerCardView>, "score" | "rank"> & {
    side: Side;
    state: FourShogiPublicState | ShogiPublicState;
  } = $props();
  const standard = $derived(props.game === "shogi");
  const proposed = $derived(
    state.drawProposals.some((s) => s === side) && !state.eliminations.some((e) => e.side === side),
  );
  const rank = $derived.by(() => {
    if ("mode" in state) return shogiPlayerRank(state, side);
    if (state.status !== "finished") return null;
    const winner = state.result.winner;
    return {
      rank: winner === side || winner === null ? 1 : 2,
      label: winner === null ? "引き分け" : winner === side ? "勝利" : "敗北",
    };
  });
</script>

<PlayerCardView {...props} {rank}>
  {#snippet score()}
    <span
      class="inline-flex items-center gap-1 text-brand text-xs font-bold whitespace-nowrap"
      aria-label={standard
        ? undefined
        : "担当方向 " + names[side] + (proposed ? "、引分提案中" : "")}
    >
      {standard ? (side === "south" ? "先手" : "後手") : names[side]}
      {#if proposed}<span class="text-[10px] rounded bg-[#fff0ba] px-1">
          {standard ? "持将棋" : "引分"}
        </span>{/if}
    </span>
  {/snippet}
</PlayerCardView>
