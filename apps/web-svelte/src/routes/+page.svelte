<script lang="ts">
  import { tournamentClock } from "#lib/client/tournamentClock.ts";
  import { onMount } from "svelte";
  import { generalLobbyMetadata } from "@tetraboard/protocol/lobby-metadata";
  import { renderWebSiteJsonLd } from "@tetraboard/protocol/structured-data";
  import Seo from "#lib/components/Seo.svelte";
  import SiteFooter from "#lib/components/SiteFooter.svelte";
  import { footerLinks } from "#lib/navigation.ts";
  import mark from "#lib/assets/brand/tetraboard-mark.svg?no-inline";
  import LobbyGames from "#lib/components/lobby/LobbyGames.svelte";
  import GeneralLobbyRooms from "#lib/components/lobby/GeneralLobbyRooms.svelte";
  import TournamentList from "#lib/components/tournaments/TournamentList.svelte";
  import RecentMatches from "#lib/components/matches/RecentMatches.svelte";
  import { sectionOrder } from "#lib/components/lobby/order.ts";
  import { provideProfiles } from "#lib/components/players/profiles.svelte.ts";

  import type { LobbyRoomCard } from "@tetraboard/protocol/general-lobby";
  import { restoreRegistration } from "#lib/client/registrationRestore.ts";
  import type { Draft } from "#lib/client/roomEntry.ts";
  import { session } from "#lib/client/session.svelte.ts";
  import { gameThemes } from "#lib/appTheme.ts";
  import type { PageProps } from "./$types";

  let selected = $state.raw<LobbyRoomCard>();
  let draft = $state.raw<Draft>();
  onMount(() =>
    restoreRegistration((entry) => {
      draft = entry.draft;
    }),
  );
  provideProfiles();
  let { data }: PageProps = $props();
  let mobile = $state(false);
  const viewed = new Set<number>();
  const showBand = $derived.by(() => {
    if (!$tournamentClock) return false;
    const { sections, now } = $tournamentClock;
    return (
      sections.current.some(
        (t) => t.status === "active" && t.startsAtMs <= now && now < t.endsAtMs,
      ) || sections.upcoming.some((t) => now < t.startsAtMs)
    );
  });
  onMount(() => {
    const media = matchMedia("(max-width: 767px)");
    const sync = () => (mobile = media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  });
</script>

<Seo origin={data.origin} indexable={data.indexable} path="/" {...generalLobbyMetadata} />
<svelte:head>{@html renderWebSiteJsonLd(data.origin + "/")}</svelte:head>

<main
  data-public-lobby="all"
  class="mx-auto flex w-full max-w-[1148px] flex-col gap-[22px] px-6 py-6 text-[15px] leading-[1.6] [@media(max-width:767px)]:px-4"
>
  <div class="flex items-center gap-4">
    <span
      aria-hidden="true"
      class="grid size-14 shrink-0 place-items-center rounded-panel border border-solid border-line bg-white shadow-panel [@media(max-width:767px)]:size-11"
    >
      <img src={mark} width="42" height="42" alt="" class="block [@media(max-width:767px)]:size-8" />
    </span>
    <h1 aria-label="TetraBoard" class="flex">
      <span
        class="brand-wordmark relative inline-block aspect-[485/80] shrink-0 h-7 [@media(max-width:767px)]:h-[21px]"
        role="img"
        aria-label="TetraBoard"
      >
        <span aria-hidden="true" class="brand-wordmark-tetra absolute inset-0 bg-ink"></span>
        <span aria-hidden="true" class="brand-wordmark-board absolute inset-0 bg-brand"></span>
      </span>
    </h1>
  </div>
  <p class="text-sm text-muted">
    将棋・リバーシ・五目並べを、二人でも四人でも。気軽に対戦や観戦を楽しめるオンラインボードゲームサイトです。
    <a
      href="https://x.com/tetraboard"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="TetraBoard公式X（@tetraboard、新しいタブで開く）"
      title="TetraBoard公式X（@tetraboard）"
      class="flex min-h-11 w-fit items-center gap-1.5 rounded-control text-xs text-muted no-underline hover:text-ink focus-visible:outline-[3px] focus-visible:outline-focus [&_svg]:size-3.5"
    >
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        class="shrink-0"
        fill="currentColor"
      >
        <path
          d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3L12 14.6 5.5 22H2.3l7.2-8.4L1.8 2h6.5l4.5 6.7L18.9 2ZM17.8 20h1.7L7.2 3.9H5.4L17.8 20Z"
        />
      </svg>
      <span>@tetraboard</span>
    </a>
  </p>
  {#if showBand}
    {#await import("#lib/components/tournaments/TournamentLobbyBand.svelte") then band}
      <band.default {viewed} />
    {:catch}
      <!-- 大会の帯を読み込めなくてもロビーを使えるようにします。 -->
    {/await}
  {/if}
  <LobbyGames placements={data.placements} />
  <GeneralLobbyRooms onJoin={(room) => (selected = room)} />
  <div class="flex min-w-0 flex-col gap-[22px]">
    {#each sectionOrder(mobile) as section (section)}
      {#if section === "tournaments"}
        <TournamentList game="all" />
      {:else}
        <RecentMatches game="all" />
      {/if}
    {/each}
  </div>
  <noscript>参加・観戦するにはJavaScriptを有効にしてください。</noscript>
  <SiteFooter links={footerLinks} />
</main>

{#if selected}
  {#await import("#lib/components/lobby/RoomEntryDialog.svelte")}
    <span role="status" class="sr-only">画面を読み込んでいます…</span>
  {:then dialog}
    <dialog.default
      intent="join"
      game={selected.game}
      selectedRoomId={selected.id}
      instanceId={selected.instanceId}
      theme={gameThemes[selected.game]}
      unavailable={session.current.status === "loading" || session.current.status === "error"}
      initial={draft}
      onclose={(value) => {
        draft = value;
        selected = undefined;
      }}
    />
  {/await}
{/if}
