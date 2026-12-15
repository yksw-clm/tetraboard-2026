<script lang="ts">
  import { socialSignIn } from "../../client/socialSignIn.svelte.ts";
  import { boardTimelineReturnPath, readBoardAttachmentSearch } from "./boardAttachmentSearch.ts";
  import SocialSignInButtons from "../SocialSignInButtons.svelte";
  import Modal from "../ui/Modal.svelte";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import { untrack } from "svelte";
  import { viewerKey } from "./board.svelte.ts";
  import { returnKey, type BoardDraft } from "./draft.svelte.ts";
  let {
    onclose,
    destination,
  }: { onclose: () => void; destination?: { path: string; boardDraft: BoardDraft } } = $props();
  function saveDraft() {
    try {
      const serialized = JSON.stringify({
        ...destination,
        boardDraftViewer: viewerKey(),
        createdAt: Date.now(),
        oauthStarted: true,
      });
      sessionStorage.removeItem(returnKey);
      sessionStorage.setItem(returnKey, serialized);
      if (sessionStorage.getItem(returnKey) === serialized) return;
      sessionStorage.removeItem(returnKey);
    } catch {
      /* 保存できなければ移動しません。 */
    }
    throw new Error("下書きを保存できませんでした。もう一度お試しください。");
  }
  const path = window.location.pathname.replace(/\/$/, "");
  const signIn = socialSignIn(
    "account-link",
    null,
    () =>
      path.startsWith("/games/")
        ? boardTimelineReturnPath(
            path,
            readBoardAttachmentSearch(new URLSearchParams(window.location.search)),
          )
        : path,
    untrack(() => (destination ? saveDraft : undefined)),
  );
</script>

<Modal open compact title="掲示板のアカウント連携" busy={!!signIn.pending} {onclose}>
  <div class="flex flex-col gap-4">
    <div aria-hidden="true" class="flex items-center justify-center gap-2 py-2">
      <Icon
        name="chat"
        class="size-9 text-brand motion-safe:[animation:board-link-bounce_420ms_ease-in-out]"
      /><Icon
        name="heart"
        class="size-6 text-danger fill-current motion-safe:[animation:board-link-bounce_420ms_ease-in-out_80ms]"
      />
    </div>
    <div class="grid gap-2 text-center">
      <h3 class="text-lg font-bold">
        <span class="inline-block">アカウントを連携して、</span><wbr /><span class="inline-block">
          掲示板を楽しもう！
        </span>
      </h3>
      <p class="text-sm leading-relaxed">連携すると、投稿・返信・いいねができます。</p>
    </div>
    {#if destination}<p class="text-sm font-semibold">
        連携後も、入力した内容から続けられます。
      </p>{/if}
    <SocialSignInButtons {signIn} responsive />
    {#if signIn.message}<p role="alert" class="text-sm text-danger">{signIn.message}</p>{/if}
    <Button
      appearance="quiet"
      class="self-start leading-normal"
      disabled={!!signIn.pending}
      onclick={onclose}
    >
      キャンセル
    </Button>
  </div>
</Modal>

<style>
  @keyframes -global-board-link-bounce {
    0%,
    100% {
      transform: translateY(0);
    }
    40% {
      transform: translateY(-6px);
    }
  }
</style>
