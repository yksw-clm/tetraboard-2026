<script lang="ts">
  import { untrack } from "svelte";
  import { defaultGameId, gameCatalog } from "@tetraboard/protocol/games";
  import { latestSessionCheck, loadSession, session } from "#lib/client/session.svelte.ts";
  import type { ReplayData } from "#lib/replay/frames.ts";
  import Spinner from "../ui/Spinner.svelte";
  import Button from "../ui/Button.svelte";
  import type SavedView from "./SavedMatchReplayView.svelte";
  let SavedMatchReplayView = $state.raw<typeof SavedView>();

  let {
    matchId,
    position,
    publicView,
  }: {
    matchId: string;
    position: string | null;
    publicView: boolean;
  } = $props();
  let data = $state.raw<ReplayData>();
  let failure = $state<number>();
  let sessionError = $state(false);
  let pending = $state(false);
  let attempt = $state(0);
  let wasSignedIn = false;
  const owner = $derived.by(() => {
    if (publicView) return "public";
    const state = session.current;
    if (state.status === "signed-in" && !state.user.profileCompleted) return "setup";
    return state.status === "signed-in"
      ? "user:" + (state.user.profileId ?? state.user.username ?? "")
      : state.status;
  });

  function login() {
    window.history.replaceState({ usr: { sessionLost: wasSignedIn } }, "", "/login");
    window.location.reload();
  }

  async function read(id: string, signal: AbortSignal) {
    pending = true;
    sessionError = false;
    try {
      const [{ loadReplay }, view] = await Promise.all([
        import("#lib/replay/matchReplayLoader.ts"),
        import("./SavedMatchReplayView.svelte"),
      ]);
      SavedMatchReplayView = view.default;
      for (let retry = false; ; retry = true) {
        signal.throwIfAborted();
        const started = latestSessionCheck();
        try {
          const result = await loadReplay(id, publicView, signal);
          signal.throwIfAborted();
          // 取得中に別の認証確認が完了した場合も古い応答は採用しない。
          if (!publicView && started !== latestSessionCheck())
            throw new Response(null, { status: 401 });
          data = result;
          return;
        } catch (error) {
          if (
            publicView ||
            retry ||
            signal.aborted ||
            !(error instanceof Response && error.status === 401)
          )
            throw error;
          failure = 401;
          // 分割棋譜の途中でも、進行中の確認を共有して最初から一度だけ読み直す。
          const current = latestSessionCheck();
          if (!current?.pending && started === current) void loadSession();
          const check = latestSessionCheck();
          if (check && !(await check.promise)) {
            if (!signal.aborted) sessionError = true;
            return;
          }
          if (session.current.status !== "signed-in") return;
        }
      }
    } catch (error) {
      if (!signal.aborted) failure = error instanceof Response ? error.status : 503;
    } finally {
      if (!signal.aborted) pending = false;
    }
  }

  $effect(() => {
    const id = matchId;
    void attempt;
    const identity = owner;
    data = undefined;
    if (identity === "loading") return;
    if (identity === "setup")
      return window.location.replace(
        new URLSearchParams(window.location.search).has("guestMerge")
          ? "/account/setup?guestMerge=1"
          : "/account/setup",
      );
    if (identity === "signed-out") return login();
    if (identity === "error") {
      pending = false;
      failure = 401;
      return;
    }
    if (!publicView) wasSignedIn = true;
    const controller = new AbortController();
    untrack(() => void read(id, controller.signal));
    return () => controller.abort();
  });

  async function retry() {
    if (!publicView && (owner === "error" || sessionError)) {
      pending = true;
      const previous = owner;
      await loadSession();
      if (session.current.status === "error") pending = false;
      else if (previous === owner) attempt++;
    } else attempt++;
  }
</script>

{#if data && SavedMatchReplayView}
  {#key [data, position]}
    <SavedMatchReplayView {data} {position} />
  {/key}
{:else}
  <main
    class="app-theme lobby-background flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center text-sm text-ink leading-normal wrap-anywhere"
  >
    {#if !failure || (failure === 401 && pending)}
      <div role="status" class="flex flex-col items-center gap-3 text-muted">
        <Spinner />
        <p>{failure === 401 ? "ログイン状態を確認しています…" : "棋譜を読み込んでいます…"}</p>
      </div>
    {:else}
      <p role="alert">
        {failure === 400
          ? "棋譜のURLが正しくありません。"
          : failure === 404
            ? "この棋譜は閲覧できません。"
            : owner === "error" || sessionError
              ? "ログイン状態を確認できません。再試行してください。"
              : "棋譜を取得できませんでした。もう一度お試しください。"}
      </p>
      {#if failure !== 400 && failure !== 404}
        <Button size="compact" disabled={pending} {pending} onclick={retry}>再試行</Button>
      {/if}
      <Button size="compact" href={publicView ? gameCatalog[defaultGameId].lobbyPath : "/account"}>
        {publicView ? "ロビーへ戻る" : "マイページへ戻る"}
      </Button>
      {#if publicView || failure !== 401}
        {#await import("../feedback/FeedbackEntry.svelte") then { default: FeedbackEntry }}
          <FeedbackEntry context={{ page: "error", game: "all" }} />
        {/await}
      {/if}
    {/if}
  </main>
{/if}
