<script lang="ts">
  import { socialSignIn } from "../../client/socialSignIn.svelte.ts";
  import { boardTimelineReturnPath, readBoardAttachmentSearch } from "./boardAttachmentSearch.ts";
  import SocialSignInButtons from "../SocialSignInButtons.svelte";
  import Modal from "../ui/Modal.svelte";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  let { onclose }: { onclose: () => void } = $props();
  const path = window.location.pathname.replace(/\/$/, "");
  const signIn = socialSignIn("account-link", null, () =>
    path.startsWith("/games/")
      ? boardTimelineReturnPath(
          path,
          readBoardAttachmentSearch(new URLSearchParams(window.location.search)),
        )
      : path,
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
    <SocialSignInButtons {signIn} responsive />
    {#if signIn.message}<p role="alert" class="text-sm text-danger">{signIn.message}</p>{/if}
    <Button
      appearance="quiet"
      class="min-h-11! w-full"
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
