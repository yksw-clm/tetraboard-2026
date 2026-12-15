<script lang="ts">
  import {
    badgeDefinitions,
    getBadgeIds,
    type GameId,
    type PlayerProfile,
    type PlayerProfileTarget,
    type RoomMode,
  } from "@tetraboard/protocol";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { gameAccentClasses } from "#lib/appTheme.ts";
  import { followWithState } from "#lib/client/linkState.ts";
  import { formatPlayerStatsSummary } from "./playerStatsSummary.ts";
  import { includesRatedStats, statsScopeLabel } from "./statsPresentation.ts";
  import { playerPagePath } from "./playerProfileQuery.ts";
  import { profileKey, emptyProfileState } from "./playerProfileStore.ts";
  import { useProfiles } from "./profiles.svelte.ts";
  import BadgeImage from "#lib/notifications/BadgeImage.svelte";
  import PlayerAvatar from "./PlayerAvatar.svelte";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import LobbyBoardPreview from "../lobby/LobbyBoardPreview.svelte";

  let {
    target,
    showRating = true,
    localProfile,
    game,
    mode,
  }: {
    target?: PlayerProfileTarget;
    showRating?: boolean;
    localProfile?: PlayerProfile;
    game: GameId;
    mode: RoomMode;
  } = $props();
  const profiles = useProfiles();
  let result = $state.raw(emptyProfileState);
  const profile = $derived(result.profile ?? localProfile);
  const gameLabel = $derived(
    gameCatalog[game].name +
      (gameCatalog[game].hasModes ? (mode === "singles" ? "・シングルス" : "・ダブルス") : ""),
  );
  $effect(() => {
    const source = target;
    const scope = game;
    if (!source || (localProfile && localProfile.kind !== "cpu")) return;
    let alive = true;
    let stop: (() => void) | undefined;
    void profiles.loadStore().then((store) => {
      if (!alive) return;
      const key = profileKey(source, scope);
      const sync = () => (result = store.get(key));
      stop = store.subscribe(sync);
      void store.load(source, scope);
      sync();
    });
    return () => {
      alive = false;
      stop?.();
    };
  });
  async function retry() {
    if (target) await (await profiles.loadStore()).load(target, game, true);
  }
</script>

{#snippet status()}
  <div class="flex flex-col items-start gap-2 pr-8" role="status">
    <p class="m-0 text-sm">
      {result.loading
        ? "プレイヤー情報を読み込んでいます…"
        : (result.error ?? "プレイヤー情報は準備中です。")}
    </p>
    {#if result.error}<Button
        size="compact"
        appearance="secondary"
        pending={result.loading}
        onclick={retry}>再試行</Button
      >{/if}
  </div>
{/snippet}
{#if !profile || (result.loading && !localProfile)}
  {@render status()}
{:else}
  {@const guest = profile.kind === "guest" || (profile.kind === "account" && profile.isGuest)}
  {@const rating = showRating && !guest ? profile.rating : undefined}
  <div class="flex flex-col gap-3">
    <div class="flex min-w-0 items-center gap-3 pr-8">
      <PlayerAvatar
        appearance={profile.kind === "cpu"
          ? profile
          : { kind: "human", avatarUrl: profile.avatarUrl }}
        target={profile.kind === "account" && !guest
          ? { source: "profile", profileId: profile.profileId }
          : undefined}
        class="size-12"
      />
      <div class="flex min-w-0 flex-col gap-0.5">
        <p
          class="m-0 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 font-bold leading-snug"
        >
          {#if profile.kind === "account"}
            {@const path = playerPagePath(
              { profileId: profile.profileId, username: guest ? null : profile.username },
              game,
              mode,
            )}
            <a
              href={path}
              onclick={(event) => followWithState(event, path, { profileBackSteps: 1 })}
              class="inline-flex min-w-0 items-center gap-1 rounded-sm text-brand underline underline-offset-2 focus-visible:outline-[3px] focus-visible:outline-focus focus-visible:outline-offset-2"
            >
              <span class="min-w-0 wrap-anywhere">{profile.name}</span>
            </a>
          {:else}
            <span class="min-w-0 wrap-anywhere"
              >{profile.kind === "cpu"
                ? (profile.name ?? "CPU Lv" + profile.level)
                : profile.name}</span
            >
          {/if}
          {#if guest}<span
              class="inline-flex shrink-0 rounded-full border border-neutral-200 bg-neutral-100 px-1.5 py-px text-[11px] leading-4 font-semibold text-neutral-600"
              >ゲスト</span
            >{/if}
        </p>
        {#if profile.kind === "account" && !guest && profile.username}
          <p class="m-0 text-xs text-neutral-600 wrap-anywhere">@{profile.username}</p>
        {:else if profile.kind === "cpu" && profile.cpuProfile}
          <p class="m-0 text-xs text-neutral-600 wrap-anywhere">
            CPU Lv{profile.cpuProfile.level}・{profile.cpuProfile.style}
          </p>
        {/if}
      </div>
    </div>
    {#snippet ratingLabel()}
      {#if rating}
        <p class="m-0 ml-auto flex min-w-0 items-center gap-1.5 text-sm font-semibold tabular-nums">
          <Icon name="trophy" class="size-4" />
          <span class="sr-only"
            >{rating.timing === "current"
              ? "現在のレート"
              : rating.timing === "reference"
                ? "基準レート"
                : "対局前レート"}
          </span>
          <span class="min-w-0 wrap-anywhere"
            >{rating.status === "rated"
              ? Math.round(rating.rating)
              : rating.status === "placement"
                ? "認定中"
                : "記録なし"}</span
          >
        </p>
      {/if}
    {/snippet}
    {#if profile.kind === "account"}
      {#if !guest && profile.profileMessage}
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
      <section
        aria-label={gameLabel}
        class={[
          gameAccentClasses[game],
          "flex min-w-0 flex-col gap-1.5 rounded-control bg-[color-mix(in_srgb,var(--game-accent)_6%,white)] p-2.5",
        ]}
      >
        <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <p
            class="m-0 flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--game-accent)]"
          >
            <LobbyBoardPreview {game} compact class="w-4! rotate-0! shadow-none!" />{gameLabel}
          </p>
          {@render ratingLabel()}
        </div>
        <div>
          <p class="m-0 text-xs tabular-nums wrap-anywhere">
            {formatPlayerStatsSummary(profile.stats, mode)}
          </p>
          {#if !includesRatedStats(game, mode)}<p class="m-0 text-xs text-neutral-600">
              {statsScopeLabel(game, mode)}
            </p>{/if}
        </div>
        {#if gameCatalog[game].hasModes && mode === "singles" && profile.badges?.length}
          {@const badges = profile.badges}
          <section aria-label="獲得済みバッジ" class="flex flex-wrap gap-1">
            {#each getBadgeIds(game) as id}
              {@const badge = badges.find((b) => b.id === id)}
              {#if badge}
                {@const definition = badgeDefinitions[id]}
                <span
                  role="img"
                  aria-label={`${definition.name}・星${badge.tier}・${badge.value}${definition.unit}`}
                >
                  <BadgeImage {game} b={badge} />
                </span>
              {/if}
            {/each}
          </section>
        {/if}
      </section>
      {#if !guest && profile.favoriteGames?.length}
        <section aria-label="お気に入りゲーム" class="flex min-w-0 gap-2 items-start">
          <Icon name="heart" class="mt-2 size-4 text-muted" />
          <ul class="m-0 flex list-none flex-wrap gap-1.5 p-0 min-w-0">
            {#each profile.favoriteGames as favorite}
              <li
                class={[
                  gameAccentClasses[favorite],
                  "inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--game-accent)_8%,white)] px-2 py-1 text-xs font-semibold text-[var(--game-accent)]",
                ]}
              >
                <LobbyBoardPreview
                  game={favorite}
                  compact
                  class="w-5! rotate-0! shadow-none!"
                />{gameCatalog[favorite].name}
              </li>
            {/each}
          </ul>
        </section>
      {/if}
    {:else}
      <div
        class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-control bg-neutral-100 px-2.5 py-2"
      >
        <p class="m-0 text-xs text-neutral-600">
          {profile.kind === "guest" ? "ID・戦績なし" : "戦績集計対象外"}
        </p>
        {@render ratingLabel()}
      </div>
      {#if localProfile && (result.loading || result.error)}{@render status()}{/if}
    {/if}
  </div>
{/if}
