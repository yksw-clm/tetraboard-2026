<script lang="ts">
  import type { Snippet } from "svelte";
  import type { BoardPublishedPost, BoardReply } from "@tetraboard/protocol/board";
  import { boardPostPath } from "@tetraboard/protocol/board-presentation";
  import type { GameId } from "@tetraboard/protocol/games";
  import { session } from "../../client/session.svelte.ts";
  import type { Board } from "./board.svelte.ts";
  import { BoardRequestError } from "./requestError.ts";
  import { touch, control } from "./reaction.ts";
  import Button from "../ui/Button.svelte";
  import Popup from "../ui/Popup.svelte";
  import Icon from "../ui/Icon.svelte";
  let {
    item,
    board,
    game,
    replies,
  }: { item: BoardPublishedPost | BoardReply; board: Board; game: GameId; replies: Snippet } =
    $props();
  const post = $derived("status" in item ? item : null);
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
  const accountError = $derived(
    session.current.status === "error"
      ? "ログイン状態を確認できません。再試行してください。"
      : undefined,
  );
  let dialog = $state<"report" | "delete" | "link">();
  let optimistic = $state<Pick<BoardReply, "liked" | "likeCount">>();
  let notice = $state<string>();
  let error = $state<string>();
  let copied = $state<boolean>();
  const like = $derived(optimistic ?? item);
  function report() {
    notice = undefined;
    error = accountError ?? (!user ? "通報するにはログインしてください。" : undefined);
    if (!error) dialog = "report";
  }
  function toggle() {
    if (board.busy || optimistic || dialog) return;
    error =
      accountError ??
      (user && !user.isGuest && !user.profileCompleted
        ? "プロフィールの初回設定を完了するといいねできます。"
        : undefined);
    if (error) return;
    if (!user || user.isGuest) {
      dialog = "link";
      return;
    }
    void board.write(async (api, signal) => {
      optimistic = {
        liked: !item.liked,
        likeCount: Math.max(0, item.likeCount + (item.liked ? -1 : 1)),
      };
      try {
        const result = await api.like(item, signal);
        signal.throwIfAborted();
        board.like(item.id, result);
      } catch (e) {
        error = e instanceof BoardRequestError ? e.message : "いいねを更新できませんでした。";
      } finally {
        optimistic = undefined;
      }
    });
  }
  async function menu(value: string) {
    if (!post) return;
    if (value === "delete") {
      if (post.own && !board.busy) dialog = "delete";
      return;
    }
    copied = undefined;
    try {
      await navigator.clipboard.writeText(
        new URL(boardPostPath(post.publicNumber), window.location.origin).href,
      );
      copied = true;
    } catch {
      copied = false;
    }
  }
</script>

<div class="grid gap-1">
  <div class="flex flex-wrap items-center gap-2">
    {@render replies()}
    <button
      type="button"
      class={[
        control,
        "border-0 bg-transparent aria-disabled:cursor-default relative z-10",
        like.liked ? "text-danger" : "text-ink-secondary",
      ]}
      aria-label="いいね"
      aria-pressed={like.liked}
      aria-disabled={board.busy || undefined}
      {...touch}
      onclick={toggle}
    >
      <Icon
        name="heart"
        class={"pointer-events-none size-5 motion-safe:transition-transform motion-safe:duration-100 motion-safe:group-hover/reaction:scale-110 motion-safe:group-active/reaction:scale-90 motion-safe:group-data-[touch-pressed]/reaction:scale-90 " +
          (like.liked ? "fill-current" : "")}
      />{like.likeCount}
    </button>
    {#if !post && item.own}
      <Button
        appearance="quiet"
        size="compact"
        class="relative z-10 ml-auto"
        disabled={board.busy}
        onclick={() => (dialog = "delete")}
      >
        削除
      </Button>
    {:else if !item.own}
      <Button
        appearance="quiet"
        size="compact"
        class={post ? "relative z-10" : "relative z-10 ml-auto"}
        disabled={board.busy}
        onclick={report}
      >
        通報
      </Button>
    {/if}
    {#if post}
      <Popup
        label="投稿メニュー"
        popoverClass="box-content"
        keyboardHighlightOnly
        items={[
          { value: "copy", label: "リンクをコピー" },
          ...(post.own ? [{ value: "delete", label: "削除", disabled: board.busy }] : []),
        ]}
        onaction={menu}
      >
        {#snippet option(option)}
          {#if option.value === "copy"}<Icon name="copy" />{option.label}{:else}<span
              class="text-danger"
            >
              {option.label}
            </span>{/if}
        {/snippet}
      </Popup>
      <p
        aria-live="polite"
        aria-atomic="true"
        class={copied === undefined ? "sr-only" : "basis-full text-right text-sm"}
      >
        {#if copied}リンクをコピーしました。{:else if copied === false}<span class="text-danger">
            リンクをコピーできませんでした。
          </span>{/if}
      </p>
    {/if}
  </div>
  {#if notice}<p role="status" class="text-sm">{notice}</p>{/if}
  {#if error}<p role="alert" class="text-sm text-danger">{error}</p>{/if}
  {#if dialog === "link"}
    {#await import("./LinkDialog.svelte") then link}<link.default
        onclose={() => (dialog = undefined)}
      />{/await}
  {:else if dialog}
    {#await import("./ActionDialog.svelte")}
      {#if dialog === "report"}<p role="status">通報画面を読み込んでいます…</p>{/if}
    {:then modal}
      <modal.default
        {game}
        {item}
        {board}
        report={dialog === "report"}
        onclose={(message) => {
          if (message) notice = message;
          dialog = undefined;
        }}
      />
    {/await}
  {/if}
</div>
