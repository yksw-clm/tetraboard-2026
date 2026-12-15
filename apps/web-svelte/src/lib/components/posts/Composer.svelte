<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { gameCatalog, gameIds, isGameId } from "@tetraboard/protocol/games";
  import {
    boardTextLength,
    boardTextLimit,
    type BoardAttachment,
  } from "@tetraboard/protocol/board-draft";
  import { session, loadSession, checkingSession } from "../../client/session.svelte.ts";
  import { ownFrame } from "../../client/headerData.ts";
  import { createUuid } from "../../client/createUuid.ts";
  import { BoardRequestError } from "./requestError.ts";
  import {
    openDraft,
    parseDraft,
    takeStoredDraft,
    rememberMobile,
    stale,
    type BoardDraft,
    type Draft,
  } from "./draft.svelte.ts";
  import { readBoardAttachmentSearch, boardTimelineReturnPath } from "./boardAttachmentSearch.ts";
  import { submitEntry } from "./submit.ts";
  import type { Board } from "./board.svelte.ts";
  import Button from "../ui/Button.svelte";
  import Avatar from "../ui/Avatar.svelte";
  import Attachment from "./Attachment.svelte";

  let {
    board,
    mobile,
    currentPage,
    restore,
  }: {
    board: Board;
    mobile: boolean;
    currentPage: { draft?: Draft };
    restore: () => Promise<void>;
  } = $props();
  onMount(() => {
    void restore();
  });
  const id = $props.id();
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
  const posting = $derived((board.detail ?? board.timeline)!);
  const reply = $derived(board.number !== null);
  const draft = untrack(() => {
    const { registrationReturn, boardReturnViewer, lobbyTabNavigation, boardDraftAttachment } =
      page.state as {
        registrationReturn?: unknown;
        boardReturnViewer?: string;
        lobbyTabNavigation?: boolean;
        boardDraftAttachment?: { viewer: string; id: string };
      };
    const url = new URL(page.url.href);
    const ready = user && !user.isGuest && user.profileCompleted;
    // 「元の画面へ戻る」は認証前の本人にも返す。保存領域からの自動復元は登録完了後だけ。
    const changedViewer = boardReturnViewer !== undefined && boardReturnViewer !== board.viewer;
    const returned =
      ready || boardReturnViewer === board.viewer
        ? parseDraft(registrationReturn, url, board)
        : undefined;
    const initial = changedViewer
      ? undefined
      : (returned ?? (ready ? takeStoredDraft(url, board) : undefined));
    const draft =
      !initial && currentPage.draft?.viewer === board.viewer
        ? currentPage.draft
        : openDraft(board, initial, mobile && !!lobbyTabNavigation);
    if (session.current.status === "error") return draft;
    currentPage.draft = draft;
    board.visit.draft = draft;

    const state = { ...page.state } as Record<string, unknown>;
    let changed = false;
    if (returned || boardReturnViewer !== undefined) {
      delete state.boardReturnViewer;
      delete state.registrationReturn;
      changed = true;
    }
    if (board.game) {
      if (changedViewer || stale(boardDraftAttachment, board.viewer)) {
        draft.changeAttachment(null);
        url.searchParams.delete("match");
        url.searchParams.delete("position");
        delete state.boardDraftAttachment;
        changed = true;
      } else if (url.searchParams.has("match") || url.searchParams.has("position")) {
        draft.changeAttachment(readBoardAttachmentSearch(url.searchParams));
        if (returned && draft.attachment)
          state.boardDraftAttachment = { viewer: board.viewer, id: draft.id };
      } else if (mobile && draft.attachment) {
        url.searchParams.set("match", draft.attachment.matchId);
        url.searchParams.set("position", String(draft.attachment.position));
        state.boardDraftAttachment = { viewer: board.viewer, id: draft.id };
        changed = true;
      }
    }
    if (changed) void goto(url.href, { shallow: true, replace: true, state });
    return draft;
  });
  const placeholder = $derived(
    reply ? "返信を書く" : gameCatalog[draft.game].name + "について投稿する",
  );
  let picker = $state(false);
  let revision = $state(0);
  let destination = $state.raw<{ path: string; boardDraft: BoardDraft }>();
  let pending = $state(false);
  let retrying = $state(false);
  let error = $state<string>();
  let composing = false;
  const count = $derived(boardTextLength(draft.text));
  const valid = $derived(count > 0 && count <= boardTextLimit);
  $effect(() => {
    if (
      mobile &&
      board.game &&
      board.current &&
      session.current.status !== "error" &&
      (draft.text || draft.attachment)
    )
      rememberMobile(draft);
  });
  function changeAttachment(value: BoardAttachment | null) {
    draft.changeAttachment(value);
    if (!board.game) return;

    const url = new URL(page.url.href);
    const state = { ...page.state } as Record<string, unknown>;
    if (value) {
      url.searchParams.set("match", value.matchId);
      url.searchParams.set("position", String(value.position));
      state.boardDraftAttachment = { viewer: board.viewer, id: draft.id };
    } else {
      url.searchParams.delete("match");
      url.searchParams.delete("position");
      delete state.boardDraftAttachment;
    }
    void goto(url.href, { shallow: true, replace: true, state });
  }
  function submit() {
    if (
      checkingSession() ||
      !valid ||
      composing ||
      pending ||
      picker ||
      destination ||
      board.busy ||
      !posting.acceptingPosts ||
      posting.postingStopped
    )
      return;
    const { text, game, attachment } = draft;
    if (!user || user.isGuest) {
      const path = page.url.pathname.replace(/\/$/, "");
      destination = {
        path: board.game ? boardTimelineReturnPath(path, attachment) : path,
        boardDraft: reply
          ? { kind: "reply", text }
          : board.game
            ? { kind: "post", text }
            : { kind: "post", text, game, ...(attachment ? { attachment } : {}) },
      };
      return;
    }
    pending = true;
    error = undefined;
    void board
      .write(async (api, signal) => {
        const requestId = (draft.requestId ??= createUuid());
        await submitEntry(board, draft, api, signal, {
          text,
          requestId,
          ...(attachment ? { attachment } : {}),
        });
        if (!board.current) return;
        draft.finish();
        if (attachment) changeAttachment(null);
      })
      .catch((e) => {
        error =
          e instanceof BoardRequestError
            ? e.message
            : (reply ? "返信" : "投稿") + "を送信できませんでした。";
      })
      .finally(() => (pending = false));
  }
</script>

<div
  class="card card--default rounded-panel border border-solid border-line bg-white text-ink shadow-panel p-5 min-w-0 gap-3 text-sm"
>
  {#if !posting.acceptingPosts}
    <p>現在、掲示板への投稿を受け付けていません。投稿は閲覧できます。</p>
  {:else if posting.postingStopped}
    <p>このアカウントは掲示板への投稿を停止されています。</p>
  {:else if session.current.status === "error"}
    <p role="alert">ログイン状態を確認できません。再試行してください。</p>
    <Button
      appearance="secondary"
      pending={retrying}
      onclick={async () => {
        retrying = true;
        await loadSession();
        retrying = false;
      }}
    >
      再試行
    </Button>
  {:else if checkingSession()}
    <p role="status">ログイン状態を確認しています…</p>
  {:else if user && !user.isGuest && !user.profileCompleted}
    <p>プロフィールの初回設定を完了すると投稿できます。</p>
    <Button href="/account/setup" appearance="primary">プロフィールを設定する</Button>
  {:else}
    <form
      class="grid gap-3"
      onsubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {#if !reply && !board.game}
        <div class="grid justify-items-start gap-1.5">
          <label for="{id}-game" class="font-semibold">投稿先のゲーム</label>
          <select
            id="{id}-game"
            class="min-h-11 max-w-full rounded-control border border-solid border-line bg-white px-3 text-base text-ink focus-visible:outline-[3px] focus-visible:outline-focus disabled:bg-surface-muted"
            disabled={!!draft.attachment || pending}
            aria-describedby={draft.attachment ? id + "-game-locked" : undefined}
            value={draft.game}
            onchange={(e) => {
              const game = e.currentTarget.value;
              if (isGameId(game) && game !== draft.game) {
                draft.game = game;
                draft.requestId = undefined;
                destination = undefined;
              }
            }}
          >
            {#each gameIds as game}<option value={game}>{gameCatalog[game].name}</option>{/each}
          </select>
          {#if draft.attachment}<p id="{id}-game-locked" class="text-muted">
              投稿先を変更するには、添付を外してください。
            </p>{/if}
        </div>
      {/if}
      <div class="flex min-w-0 items-start gap-2">
        {#if user}<Avatar
            src={user.avatarUrl}
            frame={$ownFrame?.enabled &&
            $ownFrame.available &&
            $ownFrame.viewerRef === user.viewerRef
              ? "gold"
              : undefined}
          />{/if}
        <textarea
          rows="3"
          class="min-w-0 flex-1 resize-y rounded-control border border-solid border-line bg-white p-3 text-base text-ink wrap-anywhere focus-visible:outline-[3px] focus-visible:outline-focus"
          aria-label={placeholder}
          aria-describedby={id}
          {placeholder}
          readonly={pending}
          value={draft.text}
          oninput={(e) => {
            draft.text = e.currentTarget.value;
            draft.requestId = undefined;
            destination = undefined;
          }}
          oncompositionstart={() => (composing = true)}
          oncompositionend={() => (composing = false)}
          onkeydown={(e) => {
            if (
              e.key === "Enter" &&
              (e.ctrlKey || e.metaKey) &&
              !e.isComposing &&
              e.keyCode !== 229 &&
              !composing
            ) {
              e.preventDefault();
              submit();
            }
          }}></textarea>
      </div>
      {#if !reply}
        {#if draft.attachment}{#key revision}<Attachment
              media={board.media}
              attachment={draft.attachment}
            />{/key}{/if}
        <div class="flex flex-wrap items-center gap-2">
          <Button
            appearance="secondary"
            size="compact"
            disabled={board.busy || pending}
            onclick={() => (picker = true)}
          >
            {draft.attachment ? "変更" : "棋譜を添付"}
          </Button>
          {#if draft.attachment}<Button
              appearance="quiet"
              size="compact"
              disabled={board.busy || pending}
              onclick={() => changeAttachment(null)}
            >
              添付を外す
            </Button>{/if}
        </div>
      {/if}
      {#if error}<p role="alert" class="text-danger">{error}</p>{/if}
      <div class="flex flex-wrap items-center justify-end gap-3">
        <span {id} class={count > boardTextLimit ? "text-danger" : "text-muted"}>
          {count}/{boardTextLimit}
        </span>
        <Button type="submit" {pending} disabled={board.busy || !valid}>
          {reply ? "返信する" : "投稿する"}
        </Button>
      </div>
    </form>
    {#if picker}
      {#await import("./AttachmentPicker.svelte") then dialog}
        <dialog.default
          game={draft.game}
          attachment={draft.attachment}
          media={board.media}
          hasHistory={!!user}
          onclose={() => (picker = false)}
          confirm={(value) => {
            changeAttachment(value);
            revision++;
            picker = false;
          }}
        />
      {/await}
    {/if}
    {#if destination}
      {#await import("./LinkDialog.svelte") then dialog}
        <dialog.default {destination} onclose={() => (destination = undefined)} />
      {/await}
    {/if}
  {/if}
</div>
