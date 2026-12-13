<script lang="ts">
  import { page } from "$app/state";
  import { session } from "#lib/client/session.svelte.ts";
  import BrandLogo from "#lib/components/BrandLogo.svelte";
  import SiteMenu from "#lib/components/SiteMenu.svelte";
  import Avatar from "#lib/components/ui/Avatar.svelte";
  import Button from "#lib/components/ui/Button.svelte";
  import Icon from "#lib/components/ui/Icon.svelte";
  import { isCurrentNavigation, siteNavigation } from "#lib/navigation.ts";

  // ヘッダー。紹介ページ（intro）はロゴと「ログイン」だけ、ほかのページはサイトのメニューを出す（オーナーの指示）。
  // 860px 以下はメニューを左のハンバーガーにまとめる。リンクはすべてページ全体を読み込み直す。
  let { variant = "site" }: { variant?: "intro" | "site" } = $props();

  let menuOpen = $state(false);
</script>

<header class={["site-header", variant]} data-sveltekit-reload>
  {#if variant === "site"}
    <button
      type="button"
      class="tb-press burger"
      aria-label="メニューを開く"
      aria-haspopup="dialog"
      aria-expanded={menuOpen}
      onclick={() => (menuOpen = true)}
    >
      <Icon name="menu" strokeWidth={2.2} />
    </button>
  {/if}
  <a class="brand" href="/"><BrandLogo /></a>
  {#if variant === "site"}
    <nav class="nav" aria-label="メインナビゲーション">
      {#each siteNavigation as item (item.href)}
        <a
          href={item.href}
          aria-current={isCurrentNavigation(page.url.pathname, item.href) ? "page" : undefined}
        >
          {item.label}
        </a>
      {/each}
    </nav>
  {/if}
  <div class="account" aria-live="polite">
    {#if variant === "intro"}
      <Button variant="outline" size="sm" href="/login">ログイン</Button>
    {:else if session.current.status === "signed-in"}
      <a class="tb-press me" href="/account">
        <Avatar size={30} src={session.current.user.avatarUrl ?? undefined} />
        <span class="name">{session.current.user.name}</span>
      </a>
    {:else if session.current.status !== "loading"}
      <a class="login" href="/login">ログイン</a>
      <Button size="sm" href="/games" class="play">遊ぶ</Button>
    {/if}
  </div>
</header>

{#if variant === "site"}
  <SiteMenu bind:open={menuOpen} />
{/if}

<style>
  .site-header {
    position: sticky;
    top: 0;
    z-index: 10;
    display: flex;
    align-items: center;
    gap: var(--tb-space-5);
    height: var(--tb-header-height);
    box-sizing: border-box;
    padding: 0 var(--tb-gutter);
    background: var(--tb-color-surface);
    border-bottom: 1px solid var(--tb-color-line);
  }
  .intro {
    justify-content: space-between;
  }
  .burger {
    display: none;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    flex: none;
    margin-left: -10px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--tb-color-ink);
    cursor: pointer;
  }
  .brand {
    display: flex;
    align-items: center;
    min-height: 44px;
    flex: none;
    text-decoration: none;
  }
  .nav {
    display: flex;
    flex: 1;
    align-self: stretch;
    align-items: center;
    gap: var(--tb-space-1);
  }
  .nav a {
    display: flex;
    align-items: center;
    align-self: stretch;
    padding: 0 12px;
    color: var(--tb-color-ink-muted);
    font-size: 14px;
    font-weight: 700;
    text-decoration: none;
  }
  .nav a:hover {
    color: var(--tb-color-ink);
  }
  /* いまの所に緑の下線 */
  .nav a[aria-current="page"] {
    color: var(--tb-color-ink);
    box-shadow: inset 0 -2.5px 0 var(--tb-color-primary);
  }
  .account {
    display: flex;
    align-items: center;
    gap: var(--tb-space-3);
    margin-left: auto;
    min-height: 44px;
  }
  .me {
    display: flex;
    align-items: center;
    gap: var(--tb-space-2);
    height: 44px;
    padding: 0 6px;
    border-radius: var(--tb-radius-pill);
    color: var(--tb-color-ink);
    font-size: 14px;
    font-weight: 700;
    text-decoration: none;
  }
  .me:hover {
    color: var(--tb-color-ink);
  }
  .login {
    display: flex;
    align-items: center;
    min-height: 44px;
    color: var(--tb-color-ink);
    font-size: 14px;
    font-weight: 700;
    text-decoration: none;
  }
  .account :global(.play) {
    height: 32px;
  }

  @media (max-width: 860px) {
    .site-header {
      gap: var(--tb-space-2);
      padding: 0 12px;
    }
    .burger {
      display: flex;
    }
    .nav,
    .name,
    .account :global(.play) {
      display: none;
    }
  }
</style>
