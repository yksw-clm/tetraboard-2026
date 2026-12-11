<script lang="ts">
  import { session } from "#lib/client/session.svelte.ts";

  // 仮のヘッダー。デザインは開発者が後で示す。行き先が React のページでも Svelte のページでも、
  // ページ全体を読み込み直す（設計文書の「並行期間の扱い」）。
  const links = [
    { href: "/how-to-play", label: "遊び方" },
    { href: "/tournaments", label: "大会" },
    { href: "/posts", label: "掲示板" },
  ];
</script>

<header class="site-header" data-sveltekit-reload>
  <a class="brand" href="/">TetraBoard</a>
  <nav aria-label="サイト">
    {#each links as link (link.href)}
      <a href={link.href}>{link.label}</a>
    {/each}
  </nav>
  <div class="account" aria-live="polite">
    {#if session.current.status === "signed-in"}
      <a href="/account">{session.current.user.name}</a>
    {:else if session.current.status === "signed-out"}
      <a href="/login">ログイン</a>
    {/if}
  </div>
</header>

<style>
  .site-header {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    align-items: center;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid #ddd;
  }
  .brand {
    font-weight: bold;
  }
  nav {
    display: flex;
    gap: 1rem;
  }
  .account {
    margin-left: auto;
  }
</style>
