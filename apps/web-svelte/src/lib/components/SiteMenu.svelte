<script lang="ts">
  import { page } from "$app/state";
  import { session } from "#lib/client/session.svelte.ts";
  import BrandLogo from "#lib/components/BrandLogo.svelte";
  import Avatar from "#lib/components/ui/Avatar.svelte";
  import Button from "#lib/components/ui/Button.svelte";
  import Icon from "#lib/components/ui/Icon.svelte";
  import {
    accountNavigation,
    footerLinks,
    isCurrentNavigation,
    siteNavigation,
  } from "#lib/navigation.ts";

  // スマホのメニュー（左から出る 300px）。ログインの呼びかけ、サイトのメニュー、マイページ・設定・フィードバック。
  let { open = $bindable(false) }: { open?: boolean } = $props();

  let dialog: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  });

  function onclick(event: MouseEvent) {
    if (event.target === dialog) dialog.close();
  }

  const legalLinks = footerLinks.filter((link) => link.href !== "/feedback");
</script>

<dialog
  bind:this={dialog}
  class="menu"
  aria-label="メニュー"
  onclose={() => (open = false)}
  {onclick}
  data-sveltekit-reload
>
  <div class="panel">
    <div class="head">
      <BrandLogo markSize={24} wordmarkHeight={16} />
      <button
        type="button"
        class="grid size-11 place-items-center bg-transparent"
        aria-label="メニューを閉じる"
        onclick={() => dialog?.close()}
      >
        <Icon name="close" />
      </button>
    </div>

    {#if session.current.status !== "loading"}
      <div class="me">
        {#if session.current.status === "signed-in"}
          <div class="profile">
            <Avatar size={40} src={session.current.user.avatarUrl ?? undefined} />
            <span class="profile-text">
              <span class="name">{session.current.user.name}</span>
              {#if session.current.user.isGuest}
                <span class="note">ゲストで遊んでいます</span>
              {/if}
            </span>
          </div>
          {#if session.current.user.isGuest}
            <Button href="/login" block>ログインして記録を残す</Button>
          {/if}
        {:else}
          <Button href="/login" block>ログイン</Button>
        {/if}
      </div>
    {/if}

    <ul class="primary">
      {#each siteNavigation as item (item.href)}
        {@const current = isCurrentNavigation(page.url.pathname, item.href)}
        <li>
          <a href={item.href} aria-current={current ? "page" : undefined}>
            <Icon name={item.icon} strokeWidth={2.1} />{item.label}
          </a>
        </li>
      {/each}
    </ul>
    <ul class="secondary">
      {#each accountNavigation as item (item.href)}
        <li><a href={item.href}>{item.label}</a></li>
      {/each}
    </ul>
    <div class="legal">
      {#each legalLinks as link (link.href)}
        <a href={link.href}>{link.label}</a>
      {/each}
    </div>
  </div>
</dialog>

<style>
  .menu {
    width: 300px;
    max-width: 84vw;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    background: var(--tb-color-surface);
    color: var(--tb-color-ink);
    box-shadow: 12px 0 40px -12px rgb(0 0 0 / 35%);
  }
  .menu::backdrop {
    background: rgb(10 20 14 / 45%);
  }
  .panel {
    display: flex;
    flex-direction: column;
    min-height: 100%;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 52px;
    padding: 0 4px 0 16px;
    border-bottom: 1px solid var(--tb-color-line-soft);
  }
  .me {
    display: flex;
    flex-direction: column;
    gap: var(--tb-space-3);
    padding: var(--tb-space-4);
    border-bottom: 1px solid var(--tb-color-line-soft);
  }
  .profile {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .profile-text {
    display: flex;
    flex-direction: column;
    line-height: 1.35;
  }
  .name {
    font-size: 15px;
    font-weight: 700;
  }
  .note {
    font-size: 12px;
    color: var(--tb-color-ink-muted);
  }
  ul {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: var(--tb-space-2);
    list-style: none;
  }
  .primary a {
    display: flex;
    align-items: center;
    gap: var(--tb-space-3);
    height: 48px;
    padding: 0 12px;
    border-radius: 14px;
    color: var(--tb-color-ink);
    font-size: 16px;
    font-weight: 700;
    text-decoration: none;
  }
  .primary a[aria-current="page"] {
    background: var(--tb-color-selected-bg);
    color: var(--tb-color-selected-ink);
  }
  .secondary {
    border-top: 1px solid var(--tb-color-line-soft);
  }
  .secondary a {
    display: flex;
    align-items: center;
    height: 44px;
    padding: 0 12px;
    border-radius: var(--tb-radius-filter);
    color: var(--tb-color-ink);
    font-size: 15px;
    font-weight: 500;
    text-decoration: none;
  }
  .legal {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    margin-top: auto;
    padding: var(--tb-space-4);
    font-size: 12px;
  }
  .legal a {
    display: flex;
    align-items: center;
    min-height: 32px;
    color: var(--tb-color-ink-muted);
    text-decoration: none;
  }
</style>
