<script lang="ts">
  import { SvelteSet } from "svelte/reactivity";
  import { goto, refreshAll } from "$app/navigation";
  import { page } from "$app/state";
  import { gameCatalog, gameIds, type GameId } from "@tetraboard/protocol/games";
  import type { RoomMode } from "@tetraboard/protocol";
  import { session } from "../../client/session.svelte.ts";
  import { appThemeClasses, gameAccentClasses } from "../../appTheme.ts";
  import type { playerPage } from "../../server/player.ts";
  import { provideProfiles } from "./profiles.svelte.ts";
  import { playerGameQuery } from "./playerPath.ts";
  import PlayerAvatar from "./PlayerAvatar.svelte";
  import MatchHistoryCard from "../matches/MatchHistoryView.svelte";
  import BadgeImage from "../../notifications/BadgeImage.svelte";
  import LobbyBoardPreview from "../lobby/LobbyBoardPreview.svelte";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";
  import NoIndexHead from "../NoIndexHead.svelte";
  import ChampionTitle from "./ChampionTitle.svelte";
  import PublicDecorations from "./PublicDecorations.svelte";

  let { data }: { data: Awaited<ReturnType<typeof playerPage>> } = $props();
  provideProfiles();
  const navState = $derived(
    page.state as { expectedProfileId?: string; profileBackSteps?: number },
  );
  const steps = $derived(navState?.profileBackSteps);
  const back = $derived(
    data.target && steps && Number.isSafeInteger(steps) && steps > 0 ? steps : null,
  );
  const result = $derived(data.result.status === 200 ? data.result : null);
  const profile = $derived(result?.profile);
  const expected = $derived(
    data.target?.source === "username" && typeof navState?.expectedProfileId === "string"
      ? navState.expectedProfileId
      : null,
  );
  const unexpected = $derived(Boolean(profile && expected && profile.profileId !== expected));
  const targetKey = $derived(JSON.stringify([data.target, expected]));
  const unavailable = new SvelteSet<string>();
  const missing = $derived(data.result.status === 404 || unexpected || unavailable.has(targetKey));
  $effect(() => {
    if (data.result.status === 404 || unexpected) unavailable.add(targetKey);
  });
  const viewer = $derived(session.current.status === "signed-in" ? session.current.user : null);
  const own = $derived(
    !unexpected &&
      viewer?.profileId &&
      ((data.target?.source === "profile" && data.target.profileId === viewer.profileId) ||
        profile?.profileId === viewer.profileId),
  );
  const redirect = $derived(
    result?.canonical && result.canonical !== page.url.pathname ? result.canonical : null,
  );
  const game = $derived(data.game);
  const mode = $derived(data.mode);
  let loading = $state(false);
  async function retry() {
    loading = true;
    try {
      await refreshAll();
    } finally {
      loading = false;
    }
  }
  $effect(() => {
    if (session.current.status === "loading" || unexpected) return;
    if (own) {
      const modes = Object.fromEntries(gameIds.map((id) => [id, id === game ? mode : "singles"]));
      // React Router の履歴に選択を渡して、移行前の本人画面を開きます。
      window.history.replaceState({ usr: { accountSelection: { game, modes } } }, "", "/account");
      window.location.reload();
    } else if (redirect && !missing) {
      void goto(redirect + page.url.search + page.url.hash, {
        replaceState: true,
        state: {
          ...navState,
          expectedProfileId: data.target?.source === "profile" ? profile?.profileId : expected,
        },
      });
    }
  });
  function select(next: GameId, nextMode: RoomMode) {
    if (next === game && nextMode === mode) return;
    void goto(page.url.pathname + "?" + playerGameQuery(next, nextMode), {
      state: back ? { ...navState, profileBackSteps: back + 1 } : navState,
    });
  }
</script>

<NoIndexHead title="プレイヤーページ | TetraBoard" />
{#snippet failure(label: string, canRetry = true)}
  {#if loading}<p role="status" class="m-0 text-sm text-muted">{label}を読み込んでいます…</p>
  {:else}
    <div class="flex flex-col items-start gap-2">
      <p role={canRetry ? "alert" : undefined} class="m-0 text-sm text-danger">
        {label}を取得できませんでした。
      </p>
      {#if canRetry}<Button size="compact" appearance="secondary" onclick={retry}>
          再試行
        </Button>{/if}
    </div>
  {/if}
{/snippet}
<div class={["lobby-background flex-1 text-ink", appThemeClasses[data.shell.theme]]}>
  <main
    class="mx-auto max-w-[1148px] px-6 [@media(max-width:650px)]:px-5 flex flex-col gap-5 py-6 sm:py-8"
  >
    {#if back}<Button
        appearance="secondary"
        size="compact"
        class="self-start"
        onclick={() => window.history.go(-back!)}
      >
        戻る
      </Button>{/if}
    {#if missing}
      <Card wrapContent={false}>
        <h1 class="m-0 text-xl font-bold">プレイヤーページ</h1>
        <p role="status" class="m-0">プロフィールを表示できません。</p>
      </Card>
    {:else}
      <Card wrapContent={false}>
        {#if profile && result}
          {#snippet identity(months?: number | null)}
            <div class="flex min-w-0 items-center gap-3">
              <PlayerAvatar
                appearance={{ kind: "human", avatarUrl: profile.avatarUrl }}
                class="size-14"
                target={profile.isGuest
                  ? undefined
                  : { source: "profile", profileId: profile.profileId }}
              />
              <div class="min-w-0">
                <h1 class="m-0 text-xl font-bold wrap-anywhere">{profile.name}</h1>
                <p class="m-0 text-sm text-muted wrap-anywhere">
                  {profile.username ? "@" + profile.username : ""}{#if profile.isGuest}<span
                      class:ml-2={!!profile.username}
                    >
                      ゲスト
                    </span>{/if}
                </p>
              </div>
            </div>
            {#key profile.profileId}<ChampionTitle
                profileId={profile.profileId}
                count={result.wins}
              />{/key}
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
                      <LobbyBoardPreview
                        game={id}
                        compact
                        class="w-5! rotate-0! shadow-none!"
                      /><span class="min-w-0 wrap-anywhere">{gameCatalog[id].name}</span>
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
                  onerror={(event) =>
                    ((event.currentTarget as HTMLImageElement).style.visibility = "hidden")}
                />
                <div class="min-w-0 wrap-anywhere">
                  <p class="m-0 text-sm font-semibold">サポーター</p>
                  <p class="m-0 text-sm">連続{months}ヶ月</p>
                </div>
              </div>
            {/if}
          {/snippet}
          <PublicDecorations
            profileId={profile.isGuest || own || redirect || session.current.status === "loading"
              ? null
              : profile.profileId}
            scope={JSON.stringify([page.url.pathname, viewer?.profileId, viewer?.viewerRef])}
            children={identity}
          />
        {:else}
          <h1 class="m-0 text-xl font-bold">プレイヤーページ</h1>
          {@render failure("プレイヤー情報")}
        {/if}
      </Card>
      <div class="flex flex-col gap-3">
        <div role="group" aria-label="プロフィールのゲーム" class="flex flex-wrap gap-2">
          {#each gameIds as id}
            {@const label = result?.labels[id]}
            <Button
              appearance={id === game ? "primary" : "secondary"}
              size="compact"
              class="min-h-11! px-3! text-sm!"
              pressed={id === game}
              onclick={() => {
                if (id !== game) select(id, "singles");
              }}
            >
              <LobbyBoardPreview game={id} compact class="w-6! rotate-0! shadow-none!" />
              <span class="text-left">
                <span>{gameCatalog[id].name}</span>
                {#if label !== undefined}<strong class="block text-xs font-bold tabular-nums">
                    {label}
                  </strong>{/if}
              </span>
            </Button>
          {/each}
        </div>
        {#if gameCatalog[game].hasModes}
          <div role="group" aria-label="プロフィールの対局モード" class="flex flex-wrap gap-2">
            {#each ["singles", "doubles"] as option}
              <Button
                size="compact"
                appearance={mode === option ? "primary" : "secondary"}
                pressed={mode === option}
                class="min-h-11!"
                onclick={() => select(game, option as RoomMode)}
              >
                {option === "singles" ? "シングルス" : "ダブルス"}
              </Button>
            {/each}
          </div>
        {/if}
      </div>
      <section aria-labelledby="public-player-stats">
        <Card wrapContent={false}>
          <h2 id="public-player-stats" class="m-0 text-lg font-bold">戦績</h2>
          {#if result}
            <div class="flex flex-col gap-3">
              <div><p class="m-0 text-xs text-muted">{result.scope}</p></div>
              <p class="m-0 text-xs tabular-nums wrap-anywhere">{result.summary}</p>
              {#if result.badges.length}<section aria-label="獲得済みバッジ">
                  <ul class="m-0 flex list-none flex-wrap gap-1 p-0">
                    {#each result.badges as { b, label }}<li class="min-w-0 max-w-full">
                        <span role="img" aria-label={label} class="inline-flex max-w-full">
                          <BadgeImage {game} {b} />
                        </span>
                      </li>{/each}
                  </ul>
                </section>{/if}
            </div>
          {:else}{@render failure("戦績", false)}{/if}
        </Card>
      </section>
      {#if result || data.target?.source === "profile"}
        <section aria-labelledby="public-player-matches">
          <Card wrapContent={false}>
            <h2 id="public-player-matches" class="m-0 text-lg font-bold">
              最近の公開棋譜（最大20局）
            </h2>
            {#if !result?.matches}{@render failure("公開棋譜")}
            {:else if result.matches.length}
              <div class="grid min-w-0 gap-3 lg:grid-cols-2">
                {#each result.matches as { match, groups } (match.id)}<MatchHistoryCard
                    {match}
                    {groups}
                    to="/matches/{match.id}"
                    showGame={false}
                  />{/each}
              </div>
            {:else}<p class="m-0 text-sm text-muted">
                このゲーム・モードの公開棋譜はありません。
              </p>{/if}
          </Card>
        </section>
      {/if}
    {/if}
  </main>
</div>
