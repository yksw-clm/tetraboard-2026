<script lang="ts">
  import { goto } from "$app/navigation";
  import {
    nextTournaments,
    getTournamentSettings,
    tournamentLobbySectionsSchema,
    type GameId,
    type TournamentCtaTarget,
  } from "@tetraboard/protocol";
  import { sendFunnelEvent } from "#lib/client/funnelEvents.ts";
  import { session } from "#lib/client/session.svelte.ts";
  import { appThemeClasses, gameThemes } from "#lib/appTheme.ts";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import TournamentStatus from "./TournamentStatus.svelte";
  import { readTournamentParticipation, request } from "./tournamentApi.ts";
  import {
    tournamentCtaAction,
    tournamentCtaDetails,
    tournamentEntryState,
  } from "./tournamentCta.ts";

  let { game, placement }: { game: GameId; placement: "practice_result" } = $props();
  type EntryStatus = Parameters<typeof tournamentCtaAction>[1];
  const account = $derived(session.current);
  const user = $derived(account.status === "signed-in" ? account.user : null);
  const identity = $derived(user?.profileId ?? user?.username ?? null);
  let data = $state.raw<{
    tournament: TournamentCtaTarget;
    now: number;
    guest: boolean;
    identity: string | null;
    entryStatus: EntryStatus;
  }>();
  async function readEntry(id: number, signal: AbortSignal) {
    const viewer = { identity, guest: !user };
    let entryStatus: EntryStatus = "unknown";
    if (account.status === "signed-out") entryStatus = "not_entered";
    else if (user) {
      try {
        entryStatus = (await readTournamentParticipation(id, signal)).entered
          ? "entered"
          : "not_entered";
      } catch {
        // 参加状態が不明でも詳細へ進めます。
      }
    }
    return { ...viewer, entryStatus };
  }
  $effect(() => {
    const scope = game;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const sections = tournamentLobbySectionsSchema.parse(
          await request("/lobby?view=sections&game=" + scope, signal),
        );
        const tournament = nextTournaments(sections).find(
          (t) => getTournamentSettings(t).game === scope,
        );
        if (signal.aborted || !tournament) return;
        const entry = await readEntry(tournament.id, signal);
        if (!signal.aborted) data = { tournament, now: sections.serverTimeMs, ...entry };
      } catch {
        // 取得に失敗しても対局結果は表示します。
      }
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  });
  const entryStatus = $derived(
    data &&
      data.identity === identity &&
      (account.status === "signed-in" || account.status === "signed-out")
      ? data.entryStatus
      : "unknown",
  );
  let viewed = false;
  $effect(() => {
    if (viewed || !data) return;
    viewed = true;
    const { id, status } = data.tournament;
    sendFunnelEvent({
      name: "tournament_cta_viewed",
      tournamentId: id,
      game: getTournamentSettings(data.tournament).game,
      placement,
      status,
      entryStatus,
    });
  });
  function openTournament(
    tournament: TournamentCtaTarget,
    action: ReturnType<typeof tournamentCtaAction>["kind"],
  ) {
    const { id, status } = tournament;
    sendFunnelEvent({
      name: "tournament_cta_clicked",
      tournamentId: id,
      game: getTournamentSettings(tournament).game,
      placement,
      status,
      action,
    });
    void goto("/tournaments/" + id, { state: tournamentEntryState(placement, action) });
  }
</script>

{#if data}
  {@const { tournament, now, guest } = data}
  {@const active = tournament.status === "active"}
  {@const action = tournamentCtaAction(tournament.status, entryStatus, guest)}
  <article
    aria-label={active ? "開催中の大会" : "次の大会"}
    class={[
      appThemeClasses[gameThemes[game]],
      "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control border border-solid border-line bg-surface-muted/60 px-3 py-2.5",
    ]}
  >
    <Icon name="trophy" class="size-5 shrink-0 text-brand"/>
    <div class="min-w-0 flex-1 basis-40">
      <div class="flex flex-wrap items-center gap-x-2 text-[11px] font-bold text-brand">
        {#if active}<TournamentStatus stage="active" {game}/>{:else}次の大会{/if}
        {#if entryStatus === "entered"}<span class="text-muted">エントリー済み</span>{/if}
      </div>
      <p class="text-sm font-bold break-words">{tournament.name}</p>
      <p class="text-xs text-muted">{tournamentCtaDetails(tournament, now)}</p>
    </div>
    <Button
      size="compact"
      appearance={action.kind === "detail" ? "quiet" : "secondary"}
      class="min-h-11 [@media(max-width:400px)]:w-full"
      onclick={() => openTournament(tournament, action.kind)}
    >
      {action.label}
    </Button>
  </article>
{/if}
