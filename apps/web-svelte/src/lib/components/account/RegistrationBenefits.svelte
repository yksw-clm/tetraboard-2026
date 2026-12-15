<script lang="ts">
  import { badgeDefinitions } from "@tetraboard/protocol";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import Icon from "../ui/Icon.svelte";
  import BadgeImage from "../../notifications/BadgeImage.svelte";
  const benefits = [
    [
      "crown",
      "バッジを集めよう",
      "シングルスの対人戦やレート戦で、対局数や優勝数に応じてバッジを獲得できます。",
    ],
    ["users", "自分の戦績を残そう", "対人戦やレート戦の成績を確認し、ランキングに参加できます。"],
    [
      "board",
      "棋譜を振り返ろう",
      "アカウントで参加した対局を、マイページから見返せます。CPU戦も保存されます。",
    ],
  ] as const;
</script>

<ul class="m-0 flex list-none flex-col gap-3 p-0 text-left">
  {#each benefits as [icon, title, text]}
    <li class="flex items-start gap-2.5">
      <Icon name={icon} class="mt-0.5 text-primary" />
      <div class="min-w-0 flex-1">
        <strong class="block text-sm">{title}</strong>
        <p class="m-0 text-xs leading-relaxed text-muted">{text}</p>
        {#if icon === "crown"}
          <div class="@container mt-2 rounded-panel bg-surface-muted p-3">
            <div class="grid grid-cols-1 gap-3 @min-[300px]:grid-cols-2">
              {#each ["four-reversi", "four-shogi"] as const as game}
                <div class="flex min-w-0 flex-col items-center gap-1">
                  <span class="text-xs font-bold">{gameCatalog[game].name}</span>
                  <figure class="m-0 flex flex-col items-center gap-1">
                    <div class="flex gap-2">
                      {#each ["games", "wins"] as const as id}
                        <span
                          role="img"
                          aria-label={gameCatalog[game].name +
                            "・" +
                            badgeDefinitions[id].name +
                            "・星1の例"}
                        >
                          <BadgeImage {game} b={{ id, tier: 1, value: 0 }} />
                        </span>
                      {/each}
                    </div>
                    <figcaption class="text-[11px] text-muted">獲得できるバッジの例</figcaption>
                  </figure>
                </div>
              {/each}
            </div>
          </div>
        {/if}
      </div>
    </li>
  {/each}
</ul>
