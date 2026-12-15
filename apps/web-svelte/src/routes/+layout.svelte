<script lang="ts">
  import { onMount } from "svelte";
  import { afterNavigate, beforeNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { pageShell, provideFullscreen } from "#lib/pageShell.ts";
  import { isExcludedVisitPath } from "@tetraboard/protocol/visit-html";
  import { visitContract } from "@tetraboard/protocol/visits";
  import { profileSetupPath } from "#lib/client/profileSetup.ts";
  import { session, watchSession } from "#lib/client/session.svelte.ts";
  import InitialNavigation from "#lib/components/InitialNavigation.svelte";
  import SiteFooter from "#lib/components/SiteFooter.svelte";
  import SiteHeader from "#lib/components/SiteHeader.svelte";
  import { isGameViewPath, shouldReloadPage } from "#lib/navigation.ts";
  import { practiceGameForPath } from "@tetraboard/protocol/games";
  import { provideNotifications } from "#lib/notifications/centerContext.ts";
  import { setAppToastQueue } from "#lib/notifications/toastContext.ts";
  import { ToastQueue } from "#lib/notifications/toastQueue.ts";
  import type { LayoutProps } from "./$types";
  import "#lib/styles/global.css";

  const notifications = $state({});
  provideNotifications(notifications);
  setAppToastQueue(new ToastQueue());
  let { children, data }: LayoutProps = $props();

  const shell = $derived(pageShell(page.data.shell));
  const fullscreen = $state({ active: false });
  provideFullscreen(fullscreen);
  const postError = $derived(page.route?.id === "/posts/[number]" && page.status >= 400);
  const tournamentList = $derived(page.route?.id === "/tournaments" && page.status < 400);
  const replay = $derived(
    page.route?.id === "/matches/[matchId]" || page.route?.id === "/account/matches/[matchId]",
  );
  const hideHeader = $derived(postError || tournamentList || replay || fullscreen.active);

  // 訪問の目印。HTML を返す Worker が、200 番台の応答で計測の対象のパスにだけ付ける（ADR 0014）。
  const markVisit = $derived(page.status < 300 && !isExcludedVisitPath(page.url.pathname));

  const practicing = $derived(practiceGameForPath(page.url.pathname) !== undefined);
  const mergeUser = $derived(
    !practicing &&
      page.url.searchParams.get("guestMerge") === "1" &&
      session.current.status === "signed-in" &&
      !session.current.user.isGuest
      ? session.current.user
      : null,
  );
  // 連携からの復帰は、初回設定や登録完了後の移動より先に設定画面へ渡す。
  const setup = $derived(
    !page.data.loginProviderReturn && profileSetupPath(session.current, page.url, page.state),
  );
  $effect(() => {
    if (setup) location.replace(setup);
  });
  let mounted = $state(false);
  let toastAttempt = $state(0);
  function retryToastOnReturn() {
    const retry = () => toastAttempt++;
    window.addEventListener("online", retry);
    window.addEventListener("focus", retry);
    return () => {
      window.removeEventListener("online", retry);
      window.removeEventListener("focus", retry);
    };
  }
  onMount(() => {
    mounted = true;
    return watchSession();
  });
  beforeNavigate(({ to, cancel }) => {
    if (!to || !shouldReloadPage(to.route.id, data.passThroughRouteIds)) return;
    cancel();
    location.href = to.url.href;
  });
  afterNavigate(({ from, to }) => {
    if (!from || !to || from.url.pathname === to.url.pathname) return;
    void import("#lib/client/funnelEvents.ts")
      .then(({ pageViewed }) => pageViewed(from.url.pathname, to.url.pathname))
      .catch(() => {});
  });
</script>

<svelte:head>
  {#if markVisit}
    <meta name={visitContract.meta.name} content={visitContract.meta.content} />
  {/if}
</svelte:head>

{#if mergeUser}
  {#await import("#lib/components/account/GuestMergeConfirmation.svelte") then merge}
    <merge.default user={mergeUser} />
  {/await}
{/if}

{#if !setup}
  <div
    class={[
      "site app-theme text-ink",
      shell.background === "page" && "bg-page",
      shell.background === "lobby" && "lobby-background",
      page.route?.id === "/login" ||
      page.route?.id === "/account/setup" ||
      page.route?.id === "/account/settings" ||
      page.route?.id === "/account/deletion" ||
      page.route?.id === "/account"
        ? "[@media(max-width:767px)]:mb-[calc(64px+env(safe-area-inset-bottom))]"
        : !tournamentList &&
          !isGameViewPath(page.url.pathname) &&
          "[@media(max-width:767px)]:pb-[calc(64px+env(safe-area-inset-bottom))]",
    ]}
  >
    {#if !mounted && shell.initialNavigation}
      <InitialNavigation
        game={shell.initialNavigation}
        current={page.route?.id === "/games/[gameId=lobbyGame]"}
      />
    {:else if !hideHeader}
      <SiteHeader homeTo={shell.homeTo} homeLabel={shell.homeLabel} theme={shell.theme} />
    {/if}
    {#if shell.ownMain || postError}
      {@render children()}
    {:else}
      <main>
        {@render children()}
      </main>
    {/if}
    {#if shell.footer}<SiteFooter />{/if}
    {#if mounted && !practicing}
      {#key toastAttempt}
        {#await import("#lib/notifications/ToastRegion.svelte") then { default: ToastRegion }}
          <ToastRegion />
        {:catch}
          <span hidden {@attach retryToastOnReturn}></span>
        {/await}
      {/key}
    {/if}
  </div>
{/if}

<style>
  .site {
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
  }
  main {
    flex: 1;
  }
</style>
