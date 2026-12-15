<script lang="ts">
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import {
    isRatedMatchmakingGame,
    ratedMatchmakingRules,
    type AccountProfile,
    type RoomMode,
  } from "@tetraboard/protocol";
  import { lobbyGameRatingsSchema } from "@tetraboard/protocol/general-lobby";
  import { lobbyRequest } from "../lobby/lobbyRequest.ts";
  import { provideProfiles } from "../players/profiles.svelte.ts";
  import { readSetupProfile } from "../../client/profile.ts";
  import type { SessionUser } from "../../client/session.ts";
  import { loadSession, session } from "../../client/session.svelte.ts";
  import type { AccountState, Selection } from "./selection.ts";
  import { createRecords } from "./records.svelte.ts";
  import AccountShell from "./AccountShell.svelte";
  import AccountStatus from "./AccountStatus.svelte";
  import AccountTabs from "./AccountTabs.svelte";
  import AccountStats from "./AccountStats.svelte";
  import MatchHistory from "./MatchHistory.svelte";
  import AccountProfileCard from "./AccountProfileCard.svelte";
  import type { Checkout } from "./supporter.ts";
  let {
    user,
    selection,
    navState,
    update,
    failed,
    checkout,
  }: {
    user: SessionUser;
    selection: Selection;
    navState: AccountState;
    update: (changes: AccountState) => void;
    failed: boolean;
    checkout?: Checkout;
  } = $props();
  const profiles = provideProfiles();
  const records = createRecords();
  const game = $derived(selection.game);
  const mode = $derived(selection.modes[game]);
  const modes = [
    { value: "singles", label: "シングルス" },
    { value: "doubles", label: "ダブルス" },
  ] as const;
  function changeMode(mode: RoomMode) {
    update({ accountSelection: { game, modes: { ...selection.modes, [game]: mode } } });
  }
  let profile = $state.raw<AccountProfile>();
  let savedSession: SessionUser | undefined;
  let error = $state(false);
  let attempt = $state(0);
  let ratings = $state.raw<Partial<Record<GameId, string | number>>>({});
  let revision = $state(0);
  $effect(() => {
    void attempt;
    const current = user;
    // 保存直後は PATCH の結果を使い、同じ本人の別タブでの変更は再取得する。
    if (current === savedSession) return;
    const controller = new AbortController();
    error = false;
    void readSetupProfile(current, controller.signal).then(
      (details) => {
        if (controller.signal.aborted) return;
        if (details) profile = details;
        else error = true;
      },
      () => {
        if (!controller.signal.aborted) error = true;
      },
    );
    return () => controller.abort();
  });
  $effect(() => {
    if (user.isGuest) return;
    void revision;
    const current = user;
    const controller = new AbortController();
    void lobbyRequest("/lobby/game-ratings", lobbyGameRatingsSchema, controller.signal)
      .then(({ viewer, games }) => {
        if (controller.signal.aborted) return;
        if (
          !viewer ||
          viewer.profileId !== (current.profileId ?? null) ||
          viewer.username !== (current.username ?? null)
        ) {
          void loadSession(fetch, true);
          return;
        }
        const labels: typeof ratings = {};
        for (const [id, { summary }] of Object.entries(games)) {
          if (!isRatedMatchmakingGame(id)) continue;
          if (summary?.status === "rated") labels[id] = summary.rating;
          if (summary?.status === "placement")
            labels[id] = "認定戦 " + summary.games + "/" + ratedMatchmakingRules[id].placementGames;
        }
        ratings = labels;
      })
      .catch(() => {});
    return () => controller.abort();
  });
  async function retry() {
    if (error) attempt++;
    if (failed) await loadSession(fetch, true);
  }
  function save(saved: AccountProfile) {
    profile = saved;
    void profiles
      .loadStore()
      .then((store) => store.invalidate({ profileId: saved.profileId ?? undefined }));
    if (session.current.status === "signed-in" && session.current.user === user) {
      session.current = {
        status: "signed-in",
        user: {
          ...user,
          name: saved.name,
          username: saved.username ?? undefined,
          avatarUrl: saved.avatarUrl,
          nameCustomized: saved.nameCustomized,
        },
      };
      savedSession = session.current.user;
    }
  }
</script>

{#snippet identity()}
  {#if profile}<AccountProfileCard
      {game}
      {profile}
      {checkout}
      viewer={failed ? undefined : user.viewerRef}
      onsave={save}
    />{/if}
{/snippet}
<AccountShell
  profile={identity}
  {game}
  labels={ratings}
  onchange={(next) => update({ accountSelection: { ...selection, game: next } })}
>
  {#if profile}
    <AccountTabs
      items={modes}
      label="プロフィールの対局モード"
      value={mode}
      onchange={changeMode}
      hidden={!gameCatalog[game].hasModes}
    >
      {#snippet between()}{#if failed || error}<AccountStatus {retry} />{/if}{/snippet}
      <div
        class="grid min-w-0 grid-cols-1 items-start gap-5 [@media(min-width:1024px)]:grid-cols-[560px_minmax(0,1fr)]"
      >
        <AccountStats {game} {mode} {records} onrefresh={() => revision++} />
        <MatchHistory
          {game}
          {mode}
          {navState}
          {update}
          {records}
          owner={user.profileId ?? user.username ?? ""}
        />
      </div>
    </AccountTabs>
  {:else}
    <AccountStatus retry={error || failed ? retry : undefined} />
  {/if}
</AccountShell>
