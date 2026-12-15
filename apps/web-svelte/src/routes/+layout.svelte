<script lang="ts">
  import { onMount } from "svelte";
  import { afterNavigate, beforeNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { isExcludedVisitPath } from "@tetraboard/protocol/visit-html";
  import { visitContract } from "@tetraboard/protocol/visits";
  import { pageViewed } from "#lib/client/funnelEvents.ts";
  import { loadSession } from "#lib/client/session.svelte.ts";
  import SiteFooter from "#lib/components/SiteFooter.svelte";
  import SiteHeader from "#lib/components/SiteHeader.svelte";
  import { headerVariant, shouldReloadPage } from "#lib/navigation.ts";
  import type { LayoutProps } from "./$types";
  import "#lib/styles/global.css";

  let { children, data }: LayoutProps = $props();

  // 訪問の目印。HTML を返す Worker が、200 番台の応答で計測の対象のパスにだけ付ける（ADR 0014）。
  const markVisit = $derived(page.status < 300 && !isExcludedVisitPath(page.url.pathname));

  onMount(() => {
    void loadSession();
  });
  beforeNavigate(({ to, cancel }) => {
    if (!to || !shouldReloadPage(to.route.id, data.passThroughRouteIds)) return;
    cancel();
    location.href = to.url.href;
  });
  afterNavigate(({ from, to }) => {
    if (to) pageViewed(from?.url.pathname, to.url.pathname);
  });
</script>

<svelte:head>
  {#if markVisit}
    <meta name={visitContract.meta.name} content={visitContract.meta.content} />
  {/if}
</svelte:head>

<div class="site app-theme text-ink">
  <SiteHeader variant={headerVariant(page.route.id)} />
  <main>
    {@render children()}
  </main>
  <SiteFooter />
</div>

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
