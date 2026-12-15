<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { defaultGameId, isGameId, type GameId } from "@tetraboard/protocol/games";
  import type { SupporterAvatarFrame } from "@tetraboard/protocol";
  import { session } from "../client/session.svelte.ts";
  import { lastLobbyGame } from "../client/lastLobbyGame.ts";
  import type { ActiveTournament } from "../client/headerData.ts";
  import { home, isGameViewPath, tournamentPath } from "../navigation.ts";
  import { gameThemes, appThemeClasses, type AppTheme } from "../appTheme.ts";
  import BrandLogo from "./BrandLogo.svelte";
  import SiteNavigation from "./SiteNavigation.svelte";
  import NotificationBell from "../notifications/NotificationBell.svelte";
  import Button from "./ui/Button.svelte";
  import Icon from "./ui/Icon.svelte";
  let {
    homeTo = home,
    homeLabel,
    theme,
  }: { homeTo?: string; homeLabel: string; theme: AppTheme } = $props();
  let last = $state<GameId>(defaultGameId);
  let active = $state<ActiveTournament>();
  let supporter = $state<SupporterAvatarFrame>();
  const frame = $derived(supporter?.available && supporter.enabled ? ("gold" as const) : undefined);
  const id = $props.id();
  const premiumId = $derived(supporter?.available ? id : undefined);
  let menuAttempt = $state(0);
  let settings = $state(false);
  const preload = () => import("./BrowserSettings.svelte");
  const settingsTheme = $derived.by(() => {
    if (!settings || page.url.pathname !== "/account") return theme;
    const game =
      (page.state as { accountSelection?: { game: GameId } }).accountSelection?.game ??
      window.history.state?.usr?.accountSelection?.game;
    return isGameId(game) ? gameThemes[game] : theme;
  });
  onMount(() => {
    const sync = () => {
      last = lastLobbyGame.getSnapshot();
    };
    sync();
    return lastLobbyGame.subscribe(sync);
  });
  $effect(() => lastLobbyGame.visit(page.url.pathname));
  $effect(() => {
    if (isGameViewPath(page.url.pathname)) return;
    let stop: (() => void) | undefined;
    let alive = true;
    void import("../client/headerData.ts").then((m) => {
      if (alive) stop = m.watchTournaments((value) => (active = value));
    });
    return () => {
      alive = false;
      stop?.();
      active = undefined;
    };
  });
  $effect(() => {
    const viewer =
      session.current.status === "signed-in" &&
      !session.current.user.isGuest &&
      session.current.user.viewerRef;
    if (!viewer) return;
    let stop: (() => void) | undefined;
    let alive = true;
    void import("../client/headerData.ts").then((m) => {
      if (alive) stop = m.watchFrame(viewer, (value) => (supporter = value));
    });
    return () => {
      alive = false;
      stop?.();
      supporter = undefined;
    };
  });
</script>

<header data-sveltekit-reload class="border-0 border-b border-solid border-line bg-[#f9fbfac9]">
  <div
    class="mx-auto max-w-[1148px] px-6 [@media(max-width:650px)]:px-5 [@media(max-width:374px)]:px-4 min-h-[68px] [@media(max-width:767px)]:min-h-[60px] flex items-center justify-between gap-5 [@media(max-width:1023px)]:gap-3 [@media(max-width:767px)]:gap-2"
  >
    <a
      href={homeTo}
      aria-label={homeLabel}
      aria-describedby={premiumId}
      class="inline-flex shrink-0 items-center gap-3 no-underline [@media(max-width:1023px)]:gap-2"
    >
      <BrandLogo {premiumId} />
    </a>
    <SiteNavigation {last} />
    <div class="ml-auto flex shrink-0 items-center gap-2 sm:gap-4 [@media(max-width:1023px)]:gap-2">
      {#if active}
        <a
          href={tournamentPath(active.id)}
          aria-label={active.name +
            " 開催中" +
            (active.others ? "（ほか" + active.others + "件）" : "")}
          class={[
            "inline-flex min-h-11 min-w-11 justify-center items-center gap-1 rounded-control px-1 text-[11px] font-bold text-brand no-underline hover:bg-surface-muted focus-visible:outline-[3px] focus-visible:outline-focus md:gap-2 md:px-2 md:text-xs",
            appThemeClasses[gameThemes[active.game]],
          ]}
        >
          <Icon name="trophy" class="size-4" /><span class="[@media(max-width:429px)]:hidden">
            大会開催中{#if active.others}<span class="ml-1">+{active.others}</span>{/if}
          </span>
        </a>
      {/if}
      <div class="[@media(max-width:767px)]:hidden">
        {#key menuAttempt}
          {#await import("./AccountMenu.svelte")}
            <span class="text-xs text-muted" role="status">確認中…</span>
          {:then { default: AccountMenu }}
            <AccountMenu {frame} />
          {:catch}
            <Button appearance="quiet" size="compact" onclick={() => menuAttempt++}>再試行</Button>
          {/await}
        {/key}
      </div>
      <NotificationBell />
      <Button
        appearance="quiet"
        size="compact"
        label="表示・サウンド設定"
        expanded={settings}
        onfocus={preload}
        onpointerenter={preload}
        onclick={() => (settings = true)}
        class="size-11 min-w-11 p-0!"
      >
        <Icon name="preferences" />
      </Button>
    </div>
  </div>
</header>
<SiteNavigation mobile {last} {frame} />
{#if settings}{#await preload() then { default: Settings }}<Settings
      theme={settingsTheme}
      onclose={() => (settings = false)}
    />{/await}{/if}
