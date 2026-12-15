<script lang="ts">
  import { untrack } from "svelte";
  import { page } from "$app/state";
  import { beforeNavigate, goto } from "$app/navigation";
  import type { RatedMatchmakingGame } from "@tetraboard/protocol";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { gameThemes } from "#lib/appTheme.ts";
  import { session } from "#lib/client/session.svelte.ts";
  import { socialSignIn } from "#lib/client/socialSignIn.svelte.ts";
  import { matchmaking } from "#lib/client/matchmaking/matchmaking.svelte.ts";
  import { matchmakingPath } from "../lobby/roomAction.ts";
  import SocialSignInButtons from "../SocialSignInButtons.svelte";
  import Button from "../ui/Button.svelte";
  import Modal from "../ui/Modal.svelte";
  import RatingSummary from "./RatingSummary.svelte";
  import RatingGrowthPreview from "./RatingGrowthPreview.svelte";
  import MatchmakingWaitTime from "./MatchmakingWaitTime.svelte";
  import PreviousRatedMatchCard from "./PreviousRatedMatchCard.svelte";

  // GameLobby はゲームが変わるとダイアログを作り直します。
  let { game }: { game: RatedMatchmakingGame } = $props();
  const theme = $derived(gameThemes[game]);
  const title = $derived(gameCatalog[game].name + "のレート戦");
  const getQueue = untrack(() => matchmaking(game));
  const matching = $derived(getQueue());
  const { data, identity, pending, owned } = $derived(matching);
  const accountError = $derived(
    session.current.status === "error"
      ? "ログイン状態を確認できません。再試行してください。"
      : null,
  );
  const loaded = $derived(session.current.status !== "loading" && !accountError);
  const complete = $derived(
    session.current.status === "signed-in" && session.current.user.profileCompleted,
  );
  const showSignIn = $derived(
    data.status === "idle" && !pending && data.enabled && loaded && !identity,
  );
  const signIn = untrack(() => socialSignIn("rated-match", game, () => matchmakingPath(game)));
  $effect(() => {
    if (showSignIn) signIn.trackEntry();
  });
  const searching = $derived(
    (owned && data.status === "waiting") || (pending && data.status === "idle"),
  );
  const assigned = $derived(
    !data.previousMatch && (data.status === "matched" || data.status === "playing"),
  );
  const entering = $derived(assigned && owned && pending);
  const ready = $derived(
    !!(identity && !data.previousMatch && matching.verified && complete && loaded && data.enabled),
  );
  let confirm = $state(false);
  let cancelRequested = $state(false);
  let blockedDelta = $state<number>();
  let proceeding = false;
  const showConfirm = $derived(searching && (confirm || blockedDelta !== undefined));
  let actions = $state<HTMLDivElement>();
  $effect(() => {
    actions?.querySelector("button")?.focus();
  });

  beforeNavigate((navigation) => {
    if (proceeding || navigation.type !== "popstate" || !(searching || entering || signIn.pending))
      return;
    const next = navigation.to?.url;
    if (next?.pathname === page.url.pathname && next.searchParams.get("matchmaking") === "1")
      return;
    navigation.cancel();
    if (searching) blockedDelta = navigation.delta;
  });
  function close() {
    if (proceeding) return;
    const state = page.state as Record<string, unknown>;
    if (
      blockedDelta !== undefined ||
      state.matchmakingFromLobby === true ||
      state.shogiMatchmakingFromLobby === true
    ) {
      proceeding = true;
      window.history.go(blockedDelta ?? -1);
      return;
    }
    const url = new URL(page.url.href);
    url.searchParams.delete("matchmaking");
    void goto(url, { replace: true, state: {} });
  }
  function requestClose() {
    if (signIn.pending || entering) return;
    if (searching) confirm = true;
    else close();
  }
  function continueSearch() {
    confirm = false;
    cancelRequested = false;
    blockedDelta = undefined;
  }
  $effect(() => {
    if (!searching) {
      confirm = false;
      if (!cancelRequested) blockedDelta = undefined;
    }
    if (cancelRequested && data.status === "idle" && !pending) untrack(close);
  });
  let rejoin = (page.state as Record<string, unknown>).matchmakingRejoin === true;
  function clearRejoin() {
    void goto(page.url.href, { replace: true, shallow: true, state: {} });
  }
  $effect(() => {
    if (!rejoin) return;
    if (data.previousMatch) {
      rejoin = false;
      clearRejoin();
      return;
    }
    if (ready && data.status === "idle" && !pending && matching.join(clearRejoin)) rejoin = false;
  });
</script>

<Modal open {title} {theme} busy={entering || !!signIn.pending} onrequestclose={requestClose}>
  <div class="flex flex-col gap-4">
    {#if showSignIn}
      <div class="flex flex-col items-center gap-3 py-2 text-center">
        <RatingGrowthPreview />
        <h3 class="m-0 text-xl font-bold leading-relaxed">
          アカウントを連携して、<span class="inline-block">レート戦に挑戦！</span>
        </h3>
        <p class="text-sm leading-relaxed text-muted">
          対局でレートを上げて、<span class="inline-block">ランキング上位を目指そう！</span>
        </p>
      </div>
    {/if}
    {#if identity}
      {#key identity}<RatingSummary {game} />{/key}
      {#if data.serverNowMs === 0 && !matching.error}<p role="status">
          対局状況を確認しています…
        </p>{/if}
    {/if}
    {#if data.status === "idle" && !pending && data.enabled === false}<p role="status">
        {title}は準備中です。
      </p>{/if}
    {#if searching}
      {#if data.status === "waiting" && data.joinedAtMs !== undefined}
        {#key data.operationId}
          <MatchmakingWaitTime
            joinedAtMs={data.joinedAtMs}
            estimatedMatchAtMs={matching.error ? undefined : data.estimatedMatchAtMs}
            serverNowMs={data.serverNowMs}
            receivedAtMs={data.receivedAtMs}
          />
        {/key}
      {:else}<p role="status">対戦相手を探しています…</p>{/if}
    {/if}
    {#if identity && data.enabled && !assigned && !data.previousMatch && data.waitingCount !== undefined}<p
        class="text-sm"
      >
        {data.waitingCount}人が待機中
      </p>{/if}
    {#if identity && data.previousMatch}<PreviousRatedMatchCard
        previous={data.previousMatch}
        refresh={matching.refresh}
      />{/if}
    {#if assigned && owned}<p role="status">
        対戦相手が決まりました。{entering ? "ルームへ移動しています…" : ""}
      </p>{/if}
    {#if data.status !== "idle" && !data.previousMatch && !owned}<p role="status">
        別のタブまたは端末でマッチング・対局中です。
      </p>{/if}
    {#if !showConfirm && (matching.error || accountError)}<p
        role="alert"
        class="text-sm text-danger"
      >
        {matching.error ?? accountError}
      </p>{/if}
    <div class="flex flex-col gap-2">
      {#if data.status === "idle" && !data.previousMatch && (!identity || matching.verified) && !pending}
        {#if showSignIn}
          <SocialSignInButtons {signIn} />
          {#if signIn.message}<p role="alert" class="text-sm text-danger">{signIn.message}</p>{/if}
        {:else if data.enabled && identity && !complete}
          <Button href="/account/setup">プロフィールを設定する</Button>
        {:else}
          <Button class="w-full" disabled={!ready} onclick={() => matching.join()}>
            対戦相手を探す
          </Button>
        {/if}
      {/if}
      {#if data.status !== "idle" && !data.previousMatch && !owned}
        <Button disabled={pending} onclick={matching.takeover}>このタブで続ける</Button>
      {/if}
      {#if assigned && owned && !entering}<Button onclick={matching.enter}>入室する</Button>{/if}
      {#if !showConfirm && matching.error}<Button
          appearance="secondary"
          disabled={!!signIn.pending}
          onclick={matching.refresh}
        >
          状態を確認する
        </Button>{/if}
      <Button
        class="w-full"
        appearance="secondary"
        disabled={entering || !!signIn.pending}
        onclick={requestClose}
      >
        戻る
      </Button>
    </div>
  </div>
</Modal>
{#if showConfirm}
  <Modal
    open
    title="対戦相手を探すのをやめますか？"
    compact
    {theme}
    busy={cancelRequested && pending}
    onrequestclose={continueSearch}
  >
    <p>閉じると対戦相手を探すのをやめます。</p>
    {#if matching.error}
      <div class="mt-3 flex flex-col gap-2">
        <p role="alert" class="text-sm text-danger">{matching.error}</p>
        <Button appearance="secondary" size="compact" onclick={matching.refresh}>
          状態を確認する
        </Button>
      </div>
    {/if}
    <div bind:this={actions} class="mt-4 flex flex-wrap justify-end gap-2">
      <Button appearance="secondary" disabled={cancelRequested && pending} onclick={continueSearch}>
        探し続ける
      </Button>
      <Button
        appearance="danger"
        disabled={pending}
        pending={cancelRequested && pending}
        onclick={() => {
          cancelRequested = true;
          void matching.cancel();
        }}
      >
        探すのをやめる
      </Button>
    </div>
  </Modal>
{/if}
