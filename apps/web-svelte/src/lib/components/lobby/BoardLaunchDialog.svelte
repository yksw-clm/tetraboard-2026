<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import { legalAcknowledgement, legalVersion } from "@tetraboard/protocol/legal-consent";
  import { gameThemes } from "#lib/appTheme.ts";
  import { session, latestSessionCheck } from "#lib/client/session.svelte.ts";
  import { registrationContext, sendRegistrationEntry } from "#lib/client/registrationAnalytics.ts";
  import {
    loginProviderNames,
    xLoginEnabled,
    providersWithX,
    standardProviders,
    isXAuthorizationUrl,
    rememberXSignIn,
    type SocialProvider,
  } from "#lib/client/socialProviders.ts";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import Modal from "../ui/Modal.svelte";
  import PrivacyLinks from "../PrivacyLinks.svelte";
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
  const id = $props.id();
  const controller = new AbortController();
  let content: HTMLDivElement;
  let pending = $state<SocialProvider>();
  let message = $state<string>();
  let tracked = false;
  onMount(() => ondisplay?.(content));
  onDestroy(() => controller.abort());
  function save(oauthStarted: boolean) {
    try {
      sessionStorage.setItem(
        "tetraboard:registration-return",
        JSON.stringify({ path, createdAt: Date.now(), oauthStarted }),
      );
    } catch {
      /* 保存できなくてもログインを続けます。 */
    }
  }
  async function start(provider: SocialProvider) {
    if (pending) return;
    pending = provider;
    message = undefined;
    const current = session.current;
    async function valid() {
      const check = latestSessionCheck();
      if (check?.pending && !(await check.promise)) return false;
      return !controller.signal.aborted && current === session.current;
    }
    try {
      if (!(await valid())) return;
      save(true);
      const analytics = registrationContext("account-link", link ? null : game);
      if (!tracked) sendRegistrationEntry(analytics);
      tracked = true;
      const response = await fetch("/api/auth/sign-in/social", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Legal-Consent": legalVersion },
        body: JSON.stringify({ provider, analytics }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      const result = (await response.json()) as { url?: string; message?: string } | null;
      if (!(await valid())) return;
      if (!response.ok)
        throw new Error(result?.message ?? "通信に失敗しました。もう一度お試しください。");
      const url = result?.url ? new URL(result.url) : null;
      if (
        !url ||
        !(provider === "twitter"
          ? isXAuthorizationUrl(url)
          : url.origin ===
            (provider === "google" ? "https://accounts.google.com" : "https://discord.com"))
      )
        throw new Error(loginProviderNames[provider] + "ログインを開始できませんでした。");
      rememberXSignIn(provider === "twitter");
      window.location.assign(url.href);
    } catch (e) {
      if (controller.signal.aborted) return;
      save(false);
      message = e instanceof Error ? e.message : "通信に失敗しました。もう一度お試しください。";
    } finally {
      pending = undefined;
    }
  }
</script>

<Modal
  open
  compact={link}
  title={link ? "掲示板のアカウント連携" : "掲示板を公開しました！"}
  theme={link ? "default" : gameThemes[game]}
  busy={!!pending}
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
        <div class="@container w-full flex flex-col gap-3">
          <div
            class={[
              "grid grid-cols-1 gap-2",
              link && !xLoginEnabled() && "@min-[480px]:grid-cols-2",
            ]}
          >
            {#each xLoginEnabled() ? providersWithX : standardProviders as provider}
              <Button
                appearance="secondary"
                class="min-h-11! w-full gap-2.5! border-[#747775]! bg-white px-3! text-sm! font-medium! text-[#1f1f1f]!"
                describedBy={id}
                disabled={!!pending}
                pending={pending === provider}
                onclick={() => start(provider)}
              >
                {#if provider === "google"}<span class="relative size-5 shrink-0 overflow-hidden">
                    <img
                      src="/assets/auth/google.png"
                      alt=""
                      width="40"
                      height="40"
                      class="absolute -left-2.5 -top-2.5 size-10 max-w-none"
                    />
                  </span>
                {:else}<img
                    src={provider === "twitter" ? "/assets/auth/x.svg" : "/assets/auth/discord.svg"}
                    alt=""
                    width="20"
                    height={provider === "twitter" ? 20 : 15}
                  />{/if}
                {loginProviderNames[provider]}で続ける
              </Button>
            {/each}
          </div>
          <p {id} class="text-xs leading-relaxed text-muted">{legalAcknowledgement}</p>
          <PrivacyLinks newTab />
        </div>
      </div>
    {/if}
    {#if message}<p role="alert" class="text-sm text-danger">{message}</p>{/if}
    <Button appearance="quiet" class="min-h-11! w-full" disabled={!!pending} onclick={onclose}>
      {link ? "キャンセル" : "あとで"}
    </Button>
  </div>
</Modal>
