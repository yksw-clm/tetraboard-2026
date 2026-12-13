<script lang="ts">
  import BrandLogo from "#lib/components/BrandLogo.svelte";
  import { footerLinks, officialXUrl } from "#lib/navigation.ts";
</script>

<footer class="site-footer" data-sveltekit-reload>
  <div class="inner">
    <BrandLogo markSize={22} wordmarkHeight={16} />
    <nav aria-label="フッター">
      {#each footerLinks as link (link.href)}
        <a href={link.href}>{link.label}</a>
      {/each}
      <a href={officialXUrl} target="_blank" rel="noopener noreferrer">公式X</a>
    </nav>
  </div>
</footer>

<style>
  .site-footer {
    background: var(--tb-color-surface);
    border-top: 1px solid var(--tb-color-line);
  }
  .inner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--tb-space-4);
    padding: 28px var(--tb-gutter);
  }
  nav {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 20px;
    font-size: 13px;
  }
  a {
    display: flex;
    align-items: center;
    min-height: 44px;
    color: var(--tb-color-ink-muted);
    text-decoration: none;
  }
  a:hover {
    color: var(--tb-color-ink);
  }
</style>
