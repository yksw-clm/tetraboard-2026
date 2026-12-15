<script lang="ts">
  import type { AppTheme } from "../../appTheme.ts";
  import { socialSignIn } from "../../client/socialSignIn.svelte.ts";
  import type { SocialProvider } from "../../client/socialProviders.ts";
  import SocialSignInButtons from "../SocialSignInButtons.svelte";
  import Modal from "../ui/Modal.svelte";
  import Button from "../ui/Button.svelte";
  let {
    feature,
    theme,
    choices,
    prepare,
    onclose,
    onbusy,
  }: {
    feature: string;
    theme?: AppTheme;
    choices: string;
    prepare: () => Promise<void>;
    onclose: () => void;
    onbusy: (busy: boolean) => void;
  } = $props();
  const signIn = socialSignIn("profile-edit", null, () => null);
  let saving = $state(false);
  let message = $state<string>();
  const busy = $derived(saving || !!signIn.pending);
  $effect(() => onbusy(busy));
  async function start(provider: SocialProvider) {
    if (busy) return;
    message = undefined;
    saving = true;
    signIn.trackEntry();
    try {
      await prepare();
      await signIn.start(provider);
    } catch (error) {
      message = error instanceof Error ? error.message : "連携の準備ができませんでした。";
    } finally {
      saving = false;
    }
  }
</script>

<Modal open compact title="アカウントを連携しよう" {theme} {busy} {onclose}>
  <div class="flex flex-col gap-4">
    <p class="text-sm leading-relaxed">{feature}は、{choices}と連携すると利用できます。</p>
    <p class="text-sm text-muted">ゲストで遊んだ記録を引き継げます。</p>
    <p class="text-sm font-semibold">編集中の名前とアイコンを保存してから連携します。</p>
    <SocialSignInButtons {signIn} responsive {busy} onSignIn={start} />
    {#if message || signIn.message}<p role="alert" class="text-sm text-danger">
        {message || signIn.message}
      </p>{/if}
    <Button appearance="quiet" disabled={busy} onclick={onclose}>編集に戻る</Button>
  </div>
</Modal>
