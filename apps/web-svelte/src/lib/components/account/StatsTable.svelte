<script lang="ts">
  import type { AccountStats, FourShogiFormationStats, RoomMode } from "@tetraboard/protocol";
  import { formatStatsRate } from "../players/statsPresentation.ts";
  let {
    stats,
    mode = "singles",
    formation,
  }: {
    stats: AccountStats | FourShogiFormationStats[number];
    mode?: RoomMode;
    formation?: string;
  } = $props();
  const selected = $derived("singles" in stats ? stats[mode] : stats);
  const rows = $derived.by(() => {
    const s = selected;
    const counts: [string, number][] =
      "wins" in s
        ? [
            ["勝", s.wins],
            ["敗", s.losses],
          ]
        : [
            ["優勝", s.first],
            ["2位", s.second],
            ["3位", s.third],
            ["4位", s.fourth],
          ];
    if ("knockouts" in s && typeof s.knockouts === "number") counts.unshift(["撃破", s.knockouts]);
    return [
      [
        [formation ? "使用対局数" : "対局数", s.total],
        "perfectWins" in s ? ["完全優勝数", s.perfectWins] : null,
      ],
      ...counts.map(([key, n]) => [
        [key + "数", n],
        [key + "率", formatStatsRate(n, s.total)],
      ]),
    ];
  });
</script>

<div class="overflow-hidden rounded-control border border-solid border-line/70 bg-white">
  <table
    aria-label={formation ? formation + "の戦績" : "戦績"}
    class="w-full table-fixed border-collapse text-sm"
  >
    <tbody>
      {#each rows as row}
        <tr
          class="border-0 border-b border-solid border-line/50 first:bg-surface-muted/70 last:border-b-0"
        >
          {#each row as metric}
            <td class="px-2 py-3 align-top sm:px-4">
              {#if metric}<span
                  class="grid grid-cols-[4em_minmax(0,1fr)] items-baseline gap-x-2 sm:grid-cols-[5em_minmax(0,1fr)]"
                >
                  <span class="min-w-0 text-muted wrap-anywhere">{metric[0]}</span><span
                    class="min-w-0 text-base font-semibold tabular-nums wrap-anywhere"
                  >
                    {metric[1]}
                  </span>
                </span>{/if}
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
</div>
