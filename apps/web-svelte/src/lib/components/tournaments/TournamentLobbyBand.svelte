<script lang="ts">
  import {
    nextTournaments,
    getTournamentSettings,
    tournamentStatusLabels,
  } from "@tetraboard/protocol";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { session } from "#lib/client/session.svelte.ts";
  import { tournamentClock } from "#lib/client/tournamentClock.ts";
  import { followWithState } from "#lib/client/linkState.ts";
  import { sendFunnelEvent } from "#lib/client/funnelEvents.ts";
  import { appThemeClasses, gameThemes } from "#lib/appTheme.ts";
  import Button from "../ui/Button.svelte";
  import LobbyBoardPreview from "../lobby/LobbyBoardPreview.svelte";
  import {
    tournamentCtaAction,
    tournamentCtaDetails,
    tournamentEntryState,
  } from "./tournamentCta.ts";
  import { readTournamentParticipation } from "./tournamentApi.ts";

  const placement = "general_lobby";
  let { viewed }: { viewed: Set<number> } = $props();
  const now = $derived($tournamentClock?.now ?? 0);
  const tournaments = $derived(
    $tournamentClock ? nextTournaments($tournamentClock.sections, now) : [],
  );
  const ids = $derived(
    tournaments
      .map((t) => t.id)
      .sort((a, b) => a - b)
      .join(","),
  );
  const account = $derived(session.current);
  const user = $derived(account.status === "signed-in" ? account.user : null);
  const identity = $derived(user?.profileId ?? user?.username);
  let entered = $state<Record<number, boolean>>({});
  function entryStatus(id: number) {
    if (account.status === "signed-out") return "not_entered";
    if (!user || entered[id] === undefined) return "unknown";
    return entered[id] ? "entered" : "not_entered";
  }
  $effect(() => {
    entered = {};
    const viewer = user?.viewerRef;
    if (!identity || !ids) return;
    const eligible = ids.split(",").map(Number);
    let request: AbortController | undefined;
    function refresh() {
      request?.abort();
      if (document.hidden || viewer !== user?.viewerRef) return;
      const signal = (request = new AbortController()).signal;
      entered = {};
      for (const id of eligible) {
        void readTournamentParticipation(id, signal)
          .then((result) => {
            if (!signal.aborted) entered[id] = result.entered;
          })
          .catch(() => {
            // 参加状態が不明でも詳細へ進めます。
          });
      }
    }
    const timer = setTimeout(refresh, 0);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      request?.abort();
    };
  });

  function observe(element: HTMLElement, id: number) {
    if (viewed.has(id) || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver((entries) => {
      if (
        document.hidden ||
        viewed.has(id) ||
        !entries.some((e) => e.isIntersecting && e.intersectionRatio > 0)
      )
        return;
      const t = tournaments.find((t) => t.id === id);
      if (!t) return;
      viewed.add(id);
      sendFunnelEvent({
        name: "tournament_cta_viewed",
        tournamentId: id,
        game: getTournamentSettings(t).game,
        placement,
        status: t.status,
        entryStatus: entryStatus(id),
      });
      observer.disconnect();
    });
    function visible() {
      observer.disconnect();
      if (!document.hidden && !viewed.has(id)) observer.observe(element);
    }
    visible();
    document.addEventListener("visibilitychange", visible);
    return {
      destroy() {
        observer.disconnect();
        document.removeEventListener("visibilitychange", visible);
      },
    };
  }
</script>

{#if tournaments.length}
  <section
    aria-label={tournaments.every((t) => t.status === "active") ? "開催中の大会" : "大会"}
    class="grid gap-2 [@media(min-width:768px)]:grid-cols-2"
  >
    {#each tournaments as t (t.id)}
      {@const game = getTournamentSettings(t).game}
      {@const status = entryStatus(t.id)}
      {@const action = tournamentCtaAction(t.status, status, !user)}
      {@const path = `/tournaments/${t.id}`}
      <article
        use:observe={t.id}
        class={[
          appThemeClasses[gameThemes[game]],
          "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-panel border border-solid border-line bg-white px-4 py-3 shadow-panel",
        ]}
      >
        <div
          class="flex size-11 shrink-0 items-center justify-center rounded-control bg-surface-muted"
        >
          <LobbyBoardPreview {game} compact class="w-9! rotate-0! shadow-none!" />
        </div>
        <div class="min-w-0 flex-1 basis-40">
          <div class="flex flex-wrap items-center gap-2 text-xs font-semibold text-brand">
            <span>{gameCatalog[game].name}</span>
            {#if t.status === "active"}
              <span
                class="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-surface-muted px-2.5 py-0.5 text-[11px] font-bold text-brand"
              >
                <span class="relative flex size-2" aria-hidden="true">
                  <span
                    class="absolute inline-flex size-full animate-ping rounded-full bg-brand opacity-40 motion-reduce:animate-none"
                  ></span>
                  <span class="relative inline-flex size-2 rounded-full bg-brand"></span>
                </span>{tournamentStatusLabels.active}
              </span>
            {:else}次の大会{/if}
            {#if status === "entered"}<span class="text-muted">エントリー済み</span>{/if}
          </div>
          <h2 class="text-sm font-bold break-words">{t.name}</h2>
          <p class="text-xs text-muted">{tournamentCtaDetails(t, now)}</p>
        </div>
        <Button
          href={path}
          appearance="primary"
          size="compact"
          class="min-h-11! whitespace-normal! text-center"
          onclick={(event) => {
            sendFunnelEvent({
              name: "tournament_cta_clicked",
              tournamentId: t.id,
              game,
              placement,
              status: t.status,
              action: action.kind,
            });
            followWithState(event, path, tournamentEntryState(placement, action.kind));
          }}>{action.label}</Button
        >
      </article>
    {/each}
  </section>
{/if}
