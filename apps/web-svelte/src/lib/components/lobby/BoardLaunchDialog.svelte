<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import { gameThemes } from "#lib/appTheme.ts";
  import { session } from "#lib/client/session.svelte.ts";
  import { socialSignIn } from "#lib/client/socialSignIn.svelte.ts";
  import SocialSignInButtons from "../SocialSignInButtons.svelte";

  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import Modal from "../ui/Modal.svelte";
  let {
    game,
    onclose,
    ondisplay,
    link = false,
  }: {
    game: GameId;
    onclose: () => void;
    ondisplay?: (el: HTMLElement) => void;
    link?: boolean;
  } = $props();
  const path = $derived(gameCatalog[game].lobbyPath + (link ? "" : "/posts"));
  const registered = $derived(
    session.current.status === "signed-in" && !session.current.user.isGuest,
  );
  let content: HTMLDivElement;
  onMount(() => ondisplay?.(content));
  const signIn = socialSignIn(
    "account-link",
    untrack(() => (link ? null : game)),
    () => path,
  );
</script>

<Modal
  open
  compact={link}
  title={link ? "掲示板のアカウント連携" : "掲示板を公開しました！"}
  theme={link ? "default" : gameThemes[game]}
  busy={!!signIn.pending}
  {onclose}
>
  <div
    bind:this={content}
    data-board-launch-dialog={!link || undefined}
    class="flex flex-col gap-4"
  >
    {#if link}
      <div aria-hidden="true" class="flex items-center justify-center gap-2 py-2">
        <Icon name="chat" class="size-9 text-brand" /><Icon
          name="heart"
          class="size-6 text-danger fill-current"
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
    {:else}
      <div class="space-y-2 text-sm leading-relaxed">
        <p>対局の感想や質問を投稿したり、棋譜の気になった局面を添付したりできます。</p>
        <p>掲示板はどなたでも読めます。投稿や返信にはアカウント連携が必要です。</p>
      </div>
    {/if}
    {#if registered}<Button
        appearance="primary"
        class="min-h-11! w-full"
        href={path}
        onclick={onclose}
      >
        さっそく投稿してみる
      </Button>
    {:else}
      <div class="flex flex-col gap-2">
        {#if !link}<p class="text-sm font-semibold">ユーザー登録をして投稿してみる</p>{/if}
        <SocialSignInButtons {signIn} responsive={link} />
      </div>
    {/if}
    {#if signIn.message}<p role="alert" class="text-sm text-danger">{signIn.message}</p>{/if}
    <Button
      appearance="quiet"
      class="min-h-11! w-full"
      disabled={!!signIn.pending}
      onclick={onclose}
    >
      {link ? "キャンセル" : "あとで"}
    </Button>
  </div>
</Modal>
