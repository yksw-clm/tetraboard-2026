<script lang="ts">
  import { untrack } from "svelte";
  import { gameThemes } from "../../appTheme.ts";
  import { BoardRequestError } from "./requestError.ts";
  import { loadAttachmentFrames } from "./frames.ts";
  import { readBoardMatch } from "./mediaRequests.ts";
  import type { Media } from "./media.ts";
  import Position from "./Position.svelte";
  import RecentMatches from "./RecentMatches.svelte";
  import Modal from "../ui/Modal.svelte";
  import Button from "../ui/Button.svelte";
  import TextField from "../ui/TextField.svelte";
  import { getPublicMatchContract, type RoomMode } from "@tetraboard/protocol";
  import type { BoardAttachment } from "@tetraboard/protocol/board";
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  type Target = { matchId: string; position: string | number | null };
  const invalidUrl = "このサイトの公開棋譜のURLを入力してください。";

  function readPublicMatchUrl(value: string): Target | null {
    try {
      const url = new URL(value);
      if (url.origin !== window.location.origin || url.username || url.password) return null;
      const path = /^\/matches\/([^/]+)$/.exec(url.pathname);
      const result = getPublicMatchContract.params.safeParse({ matchId: path?.[1] });
      return result.success
        ? { matchId: result.data.matchId, position: url.searchParams.get("position") }
        : null;
    } catch {
      return null;
    }
  }
  let {
    game,
    attachment,
    media,
    hasHistory,
    onclose,
    confirm,
  }: {
    game: GameId;
    attachment: BoardAttachment | null;
    media: Media;
    hasHistory: boolean;
    onclose: () => void;
    confirm: (value: BoardAttachment) => void;
  } = $props();
  let history = $state(untrack(() => hasHistory));
  let mode = $state<RoomMode>("singles");
  let url = $state("");
  let invalid = $state(false);
  let target = $state.raw<Target | null>(untrack(() => attachment));
  let preview = $state.raw<Awaited<ReturnType<typeof loadAttachmentFrames>>>();
  let position = $state(0);
  let error = $state<string>();
  let focus = $state<HTMLElement>();
  const frame = $derived(preview?.frameAt(position));
  $effect(() => {
    focus?.focus({ preventScroll: true });
  });
  $effect(() => {
    const selected = target;
    preview = undefined;
    error = undefined;
    if (!selected) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
    async function load({ matchId, position: requested }: Target) {
      try {
        const match = await readBoardMatch(matchId, signal);
        signal.throwIfAborted();
        if (match.id !== matchId) {
          error = "指定された公開棋譜を取得できませんでした。";
          return;
        }
        if (match.settings.game !== game) {
          error = "この掲示板と同じゲームの棋譜を選んでください。";
          return;
        }
        const frames = await loadAttachmentFrames(match, signal);
        signal.throwIfAborted();
        const last = frames.positions.length - 1;
        const index =
          typeof requested === "number"
            ? requested
            : requested && /^\d+$/.test(requested)
              ? Math.min(Number(requested), last)
              : last;
        if (!frames.frameAt(index)) {
          error = "棋譜の局面が見つかりません。";
          return;
        }
        position = index;
        preview = frames;
      } catch (e) {
        if (!controller.signal.aborted)
          error =
            e instanceof BoardRequestError && e.status === 404
              ? "公開棋譜が見つかりません。"
              : "棋譜を読み込めませんでした。";
      }
    }
    void load(selected);
    return () => controller.abort();
  });
</script>

<Modal open title="棋譜を添付" theme={gameThemes[game]} scrollBody {onclose}>
  <div class="m-1 grid min-w-0 gap-3">
    {#if target}
      <h3 bind:this={focus} tabindex="-1" class="m-0 text-base font-bold">添付する局面</h3>
      {#if error}<p role="alert" class="m-0 text-sm text-danger">{error}</p>
      {:else if preview && frame}
        <div class="grid min-w-0 items-start gap-3 sm:grid-cols-2">
          <div class="w-full max-w-56 justify-self-center"><Position pos={frame} /></div>
          <label class="grid min-w-0 gap-2 text-sm font-semibold">
            局面
            <select
              class="min-h-11 w-full min-w-0 rounded-control border border-solid border-input bg-surface-input px-2 text-base text-ink focus-visible:outline-[3px] focus-visible:outline-focus"
              value={position}
              onchange={(e) => (position = Number(e.currentTarget.value))}
            >
              {#each preview.positions as item, index}<option
                  value={index}
                  aria-label={item.accessibleLabel}
                >
                  {item.label}
                </option>{/each}
            </select>
          </label>
        </div>
      {:else}<p role="status" class="m-0 text-sm text-muted">棋譜を読み込んでいます…</p>{/if}
    {:else}
      <div
        bind:this={focus}
        tabindex="-1"
        role="group"
        aria-label="棋譜の選び方"
        class="flex flex-wrap gap-2"
      >
        <Button
          appearance={history ? "primary" : "secondary"}
          pressed={history}
          disabled={!hasHistory}
          onclick={() => (history = true)}
        >
          自分の対局
        </Button>
        <Button
          appearance={!history ? "primary" : "secondary"}
          pressed={!history}
          onclick={() => (history = false)}
        >
          URLを貼る
        </Button>
      </div>
      {#if history}
        {#if gameCatalog[game].hasModes}
          <div class="flex flex-wrap gap-2" role="group" aria-label="対局モード">
            {#each ["singles", "doubles"] as const as item}
              <Button
                size="compact"
                appearance={mode === item ? "primary" : "secondary"}
                pressed={mode === item}
                onclick={() => (mode = item)}
              >
                {item === "singles" ? "シングルス" : "ダブルス"}
              </Button>
            {/each}
          </div>
        {/if}
        <RecentMatches {game} {mode} select={(matchId) => (target = { matchId, position: null })} />
      {:else}
        <form
          class="grid justify-items-end gap-2"
          novalidate
          onsubmit={(e) => {
            e.preventDefault();
            target = readPublicMatchUrl(url.trim());
            invalid = !target;
          }}
        >
          <div class="w-full">
            <TextField
              type="url"
              label="公開棋譜のURL"
              bind:value={url}
              error={invalid ? invalidUrl : undefined}
              oninput={() => (invalid = false)}
              placeholder="{window.location.origin}/matches/…"
            />
          </div>
          <Button type="submit" appearance="secondary">読み込む</Button>
        </form>
      {/if}
    {/if}
  </div>
  {#snippet footer()}
    <div class="flex w-full flex-wrap items-center justify-end gap-2">
      {#if target}<Button appearance="quiet" class="mr-auto" onclick={() => (target = null)}>
          戻る
        </Button>{/if}
      <Button appearance="secondary" onclick={onclose}>キャンセル</Button>
      <Button
        disabled={!frame}
        onclick={() => {
          if (target && preview && frame) {
            media.attachment.remember(target.matchId, preview);
            confirm({ matchId: target.matchId, position });
          }
        }}
      >
        この局面を添付
      </Button>
    </div>
  {/snippet}
</Modal>
