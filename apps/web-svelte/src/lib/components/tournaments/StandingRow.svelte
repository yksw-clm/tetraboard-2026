<script lang="ts">
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import type { TournamentStanding, TournamentSettings } from "@tetraboard/protocol";
  import TournamentPlayer from "./TournamentPlayer.svelte";
  import { tournamentPoints } from "./tournamentPresentation.ts";
  let { row, game }: { row: TournamentStanding; game: TournamentSettings["game"] } = $props();
  let expanded = $state(false);
  const detailsId = $props.id();
  const stats = $derived(
    [
      ["対局数", row.games],
      ["優勝数", row.first],
      ["2位数", row.second],
      ["3位数", row.third],
      ["4位数", row.fourth],
      ["撃破数", row.knockouts],
      ["平均順位", row.games ? (row.rankSum / row.games).toFixed(2) : "—"],
    ].filter(([label]) => game === "four-shogi" || label !== "撃破数"),
  );
  const rankColor = $derived(
    row.rank === 1
      ? "text-[#876100]"
      : row.rank === 2
        ? "text-[#626b78]"
        : row.rank === 3
          ? "text-[#95542e]"
          : "text-ink",
  );
</script>

<tr
  class={`border-b border-solid border-line last:border-b-0 ${row.self ? "bg-surface-muted" : ""}`}
>
  <td
    class={`py-2 pr-1.5 pl-1 font-bold whitespace-nowrap [@media(max-width:400px)]:px-0.5 ${rankColor}`}
  >
    {row.rank ? `${row.rank}位` : "—"}
    {#if row.self}<span class="block text-[9px] font-normal text-muted">あなた</span>{/if}
  </td>
  <th scope="row" class="py-2 pr-1.5 font-normal [@media(max-width:400px)]:text-[11px]">
    <TournamentPlayer {row} {game} />
  </th>
  <td
    class="px-1 py-2 text-right whitespace-nowrap tabular-nums [@media(max-width:400px)]:px-0.5"
  >
    <strong class="text-base font-bold">{tournamentPoints(row.pointsUnits)}</strong><span
      class="ml-0.5 text-[10px] text-muted"
    >点</span>
  </td>
  {#each stats as [label, value]}
    <td class="px-1 py-2 text-right tabular-nums [@media(max-width:767px)]:hidden">
      {value}
    </td>
  {/each}
  <td class="w-11 p-0 [@media(min-width:768px)]:hidden">
    <Button
      appearance="quiet"
      size="compact"
      class="size-11 min-h-11! px-0!"
      label={`${row.name}の成績${expanded ? "を閉じる" : "を表示"}`}
      hasPopup={false}
      {expanded}
      controls={detailsId}
      onclick={() => (expanded = !expanded)}
    >
      <Icon name="chevronDown" class={`size-4 ${expanded ? "rotate-180" : ""}`} />
    </Button>
  </td>
</tr>
<tr
  hidden={!expanded}
  class={`[@media(min-width:768px)]:hidden ${row.self ? "bg-surface-muted" : ""}`}
>
  <td
    colspan={game === "four-shogi" ? 11 : 10}
    class="border-b border-solid border-line px-3 py-3"
  >
    <dl
      id={detailsId}
      aria-label={`${row.name}の大会成績`}
      class="grid grid-cols-3 gap-x-3 gap-y-2 rounded-control bg-surface-muted p-3"
    >
      {#each stats as [label, value]}
        <div>
          <dt class="text-[11px] text-muted">{label}</dt>
          <dd class="mt-0.5 font-semibold tabular-nums">{value}</dd>
        </div>
      {/each}
    </dl>
  </td>
</tr>
