<script lang="ts">
  import {
    boardReportReasonLabels,
    boardReportReasons,
    type BoardReportReason,
    type BoardPublishedPost,
    type BoardReply,
  } from "@tetraboard/protocol/board";
  import type { GameId } from "@tetraboard/protocol/games";
  import { gameThemes } from "../../appTheme.ts";
  import { session } from "../../client/session.svelte.ts";
  import { BoardRequestError } from "./requestError.ts";
  import type { Board } from "./board.svelte.ts";
  import Modal from "../ui/Modal.svelte";
  import Button from "../ui/Button.svelte";
  let {
    board,
    item,
    report,
    game,
    onclose,
  }: {
    board: Board;
    item: BoardPublishedPost | BoardReply;
    report: boolean;
    game: GameId;
    onclose: (message?: string) => void;
  } = $props();
  const type = $derived("status" in item ? "投稿" : "返信");
  const group = $props.id();
  let reason = $state<BoardReportReason>();
  let sending = $state(false);
  let error = $state<string>();
  function submit() {
    const selected = reason;
    if (board.busy || sending || (report && !selected)) return;
    void board.write(async (api, signal) => {
      sending = true;
      error = undefined;
      try {
        if (report && selected) {
          const message = await api.report(item.id, selected, signal);
          signal.throwIfAborted();
          onclose(message);
        } else {
          await api.remove(item.id, type, signal);
          await board.removed(item, api, signal);
          onclose();
        }
      } catch (e) {
        error =
          e instanceof BoardRequestError
            ? e.message
            : report
              ? "通報できませんでした。"
              : type + "を削除できませんでした。";
      } finally {
        sending = false;
      }
    });
  }
</script>

<Modal
  open
  compact
  title={type + (report ? "を通報" : "を削除しますか？")}
  theme={gameThemes[game]}
  busy={sending}
  onclose={() => onclose()}
>
  {#if report}
    <p class="text-sm">この{type}を運営に通報しますか？理由を1つ選んでください。</p>
    <fieldset disabled={sending} class="mt-2 grid gap-1">
      <legend class="sr-only">通報の理由</legend>
      {#each boardReportReasons as value (value)}
        <label class="flex min-h-8 items-center gap-2">
          <input type="radio" name={group} {value} bind:group={reason} />{boardReportReasonLabels[
            value
          ]}
        </label>
      {/each}
    </fieldset>
  {:else}<p>削除すると元に戻せません。</p>{/if}
  {#if error}<p role="alert" class="text-danger">{error}</p>{/if}
  {#snippet footer()}
    <div class="flex flex-wrap gap-2">
      <Button appearance="secondary" disabled={sending} onclick={() => onclose()}>
        キャンセル
      </Button>
      <Button
        appearance={report ? "primary" : "danger"}
        pending={sending}
        disabled={board.busy || session.current.status === "error" || (report && !reason)}
        onclick={submit}
      >
        {report ? "通報する" : "削除する"}
      </Button>
    </div>
  {/snippet}
</Modal>
