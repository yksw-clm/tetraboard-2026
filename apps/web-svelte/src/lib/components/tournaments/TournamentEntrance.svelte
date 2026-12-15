<script lang="ts">
  import { session } from "#lib/client/session.svelte.ts";
  import {
    type GameId,
    type TournamentLobbySections,
    tournamentLobbySectionsSchema,
    tournamentStatusLabels,
    tournamentSettingsDescription,
    getTournamentSettings,
  } from "@tetraboard/protocol";
  import { tournamentDate } from "@tetraboard/protocol/tournament-pages";
  import { tournamentRemainingTime } from "./tournamentPresentation.ts";
  import { readTournamentParticipation, request } from "./tournamentApi.ts";
  import { followWithState } from "#lib/client/linkState.ts";
  import { tournamentEntryState } from "./tournamentCta.ts";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import type { MobileLobby } from "./mobileLobby.ts";

  import { tournamentGameIds } from "@tetraboard/protocol";
  import SkeletonCard from "../ui/SkeletonCard.svelte";
  let {
    game,
    show,
    data = $bindable(),
    lobby,
  }: {
    game: GameId;
    show: boolean;
    data?: TournamentLobbySections;
    lobby?: MobileLobby;
  } = $props();
  const current = $derived(lobby?.active ?? data?.current ?? []);
  const upcomingList = $derived(lobby?.upcoming ?? data?.upcoming ?? []);
  const counts = $derived(
    new Map([...(data?.current ?? []), ...(data?.upcoming ?? [])].map((t) => [t.id, t.entryCount])),
  );
  let error = $state(false);
  let revision = $state(0);
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
  const identity = $derived(user?.profileCompleted ? (user.profileId ?? user.username) : undefined);
  const unavailable = $derived(
    session.current.status === "loading" || session.current.status === "error",
  );
  let entries = $state<Record<number, { entered?: boolean; error?: boolean }>>({});
  $effect(() => {
    const scope = game;
    const check = identity && !unavailable;
    void revision;
    entries = {};
    let pending: AbortController | undefined;
    async function load() {
      if (document.hidden) {
        pending?.abort();
        pending = undefined;
        return;
      }
      if (pending) return;
      const controller = new AbortController();
      pending = controller;
      const { signal } = controller;
      try {
        const next = tournamentLobbySectionsSchema.parse(
          await request("/lobby?view=sections&game=" + scope, signal),
        );
        if (signal.aborted) return;
        data = next;
        error = false;
        if (check)
          await Promise.all(
            [...current, ...upcomingList].map(async (t) => {
              if (t.status !== "active" && t.status !== "upcoming") return;
              try {
                const result = await readTournamentParticipation(t.id, signal);
                if (!signal.aborted) entries[t.id] = { entered: result.entered };
              } catch {
                if (!signal.aborted) entries[t.id] = { ...entries[t.id], error: true };
              }
            }),
          );
      } catch {
        if (!signal.aborted) error = true;
      } finally {
        if (pending === controller) pending = undefined;
      }
    }
    const timer = setTimeout(load, 0);
    const interval = setInterval(load, 5000);
    document.addEventListener("visibilitychange", load);
    return () => {
      pending?.abort();
      clearTimeout(timer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", load);
    };
  });
</script>

{#if show && !data && !error && !lobby?.now && tournamentGameIds.some((id) => id === game)}
  <div>
    <p role="status" class="sr-only">大会の情報を読み込んでいます…</p>
    <SkeletonCard class="h-28 [@media(min-width:768px)]:h-24" />
  </div>
{:else if show && (error || current.length || upcomingList.length)}
  <div class="space-y-4">
    {#if error}<p role="alert" class="text-xs text-danger">
        大会の情報を取得できませんでした。<Button
          appearance="quiet"
          size="compact"
          onclick={() => revision++}
        >
          再試行
        </Button>
      </p>{/if}
    {#each [current, upcomingList] as group, i}
      {#if group.length}<section aria-label={i ? "次回の大会" : "大会"} class="space-y-2">
          <h2 class="text-lg font-bold">{i ? "次回の大会" : "大会"}</h2>
          {#each group as t (t.id)}
            {@const path = "/tournaments/" + t.id}
            {@const announced = t.id === lobby?.announcedId}
            {@const entered = entries[t.id]?.entered}
            {@const upcoming = t.status === "upcoming"}
            {@const label = entered
              ? upcoming
                ? "エントリー済み"
                : "大会に参加"
              : user
                ? "エントリー"
                : "ゲストでエントリー"}
            <article
              aria-label={t.name}
              class="card card--default rounded-panel border border-line bg-white shadow-panel py-[10px] px-[14px] flex flex-row! flex-wrap items-center justify-between gap-x-5 gap-y-3"
            >
              <div class="flex min-w-0 flex-1 items-center gap-3">
                {#if !announced}<span
                    class="hidden size-10 shrink-0 place-items-center rounded-control bg-surface-muted text-brand sm:grid"
                  >
                    <Icon name="crown" />
                  </span>{/if}
                <div class="min-w-0">
                  {#if !announced}
                    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h3 class="text-sm font-bold">{t.name}</h3>
                      <span
                        class="rounded-full bg-surface-muted px-2.5 py-0.5 text-[11px] font-bold text-brand"
                      >
                        {tournamentStatusLabels[t.status]}
                      </span>
                      {#if !upcoming}<span class="text-xs text-muted">
                          {tournamentSettingsDescription(getTournamentSettings(t))}
                        </span>{/if}
                    </div>
                    <p class="text-xs text-muted">
                      {t.status === "finished"
                        ? "大会の結果を公開しています。"
                        : t.status === "settling"
                          ? "対局と結果の保存を待っています。順位は暫定です。"
                          : t.status === "active"
                            ? "終了まであと" +
                              tournamentRemainingTime(t, lobby?.now || data?.serverTimeMs || 0)
                            : tournamentDate(t.startsAtMs, t.endsAtMs, { showTimeZone: false })}
                    </p>
                  {/if}{#if entries[t.id]?.error}<p role="alert" class="text-xs text-danger">
                      参加状態を確認できませんでした。<Button
                        appearance="quiet"
                        size="compact"
                        onclick={() => revision++}
                      >
                        再試行
                      </Button>
                    </p>{/if}
                </div>
              </div>
              <div class="flex w-full flex-wrap items-center justify-end gap-x-4 gap-y-2 sm:w-auto">
                <p class="inline-flex items-baseline gap-1 text-xs text-muted">
                  <strong class="text-[30px] leading-none font-bold text-ink tabular-nums">
                    {counts.get(t.id) ?? t.entryCount}
                  </strong>{t.status === "active" ? "人が参加中" : "人がエントリー中"}
                </p>
                {#if !announced}<Button
                    href={path}
                    onclick={(e) =>
                      followWithState(e, path, tournamentEntryState("lobby", "detail"))}
                    size="compact"
                    class="min-h-11!"
                  >
                    {t.status === "finished" ? "結果を見る" : "詳細へ"}
                  </Button>
                {/if}{#if upcoming || t.status === "active"}
                  {#if unavailable || (identity && entered === undefined) || (entered && upcoming)}<Button
                      disabled
                      appearance="secondary"
                      size="compact"
                    >
                      {label}
                    </Button>
                  {:else}<Button
                      href={path}
                      onclick={(e) =>
                        followWithState(
                          e,
                          path,
                          tournamentEntryState("lobby", entered ? "join" : "entry"),
                        )}
                      size="compact"
                      class="min-h-11! whitespace-normal! text-center"
                    >
                      {label}
                    </Button>{/if}
                {/if}
              </div>
            </article>
          {/each}
        </section>{/if}{/each}
  </div>
{/if}
