<script lang="ts">
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import { gameAccentClasses } from "../../appTheme.ts";
  import LobbyBoardPreview from "../lobby/LobbyBoardPreview.svelte";
  let {
    profile,
    months,
  }: {
    profile: { profileMessage?: string | null; favoriteGames?: GameId[] | null };
    months?: number | null;
  } = $props();
</script>

{#if profile.profileMessage}
  <div
    aria-label="ひとこと"
    class="relative rounded-control border border-solid border-line bg-surface-muted p-3 text-sm leading-relaxed"
  >
    <span
      aria-hidden="true"
      class="absolute -top-[7px] left-[18px] size-3 rotate-45 border-0 border-t border-l border-solid border-line bg-surface-muted"
    ></span>
    <p class="relative m-0 wrap-anywhere">{profile.profileMessage}</p>
  </div>
{/if}
{#if profile.favoriteGames?.length}
  <section aria-label="お気に入りゲーム" class="flex min-w-0 gap-2 flex-col">
    <p class="m-0 text-xs text-muted">お気に入りゲーム</p>
    <ul class="m-0 flex list-none flex-wrap gap-1.5 p-0">
      {#each profile.favoriteGames as id}
        <li
          class={[
            gameAccentClasses[id],
            "inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--game-accent)_8%,white)] px-2 py-1 text-xs font-semibold text-[var(--game-accent)]",
          ]}
        >
          <LobbyBoardPreview game={id} compact class="w-5! rotate-0! shadow-none!" /><span
            class="min-w-0 wrap-anywhere"
          >
            {gameCatalog[id].name}
          </span>
        </li>
      {/each}
    </ul>
  </section>
{/if}
{#if months != null}
  <div class="flex min-w-0 items-center gap-3">
    <img
      src="/assets/badges/supporter-heart.webp"
      alt=""
      width="56"
      height="56"
      class="size-14 shrink-0 object-contain [@media(max-width:650px)]:size-12"
      onerror={(event) => ((event.currentTarget as HTMLImageElement).style.visibility = "hidden")}
    />
    <div class="min-w-0 wrap-anywhere">
      <p class="m-0 text-sm font-semibold">サポーター</p>
      <p class="m-0 text-sm">連続{months}ヶ月</p>
    </div>
  </div>
{/if}
