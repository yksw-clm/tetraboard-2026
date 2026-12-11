<script lang="ts">
  import { publicLegalPages } from "@tetraboard/protocol/legal-pages";

  // 仮のフッター。デザインは開発者が後で示す。
</script>

<footer class="site-footer" data-sveltekit-reload>
  <nav aria-label="サイトの情報">
    {#each publicLegalPages as page (page.path)}
      <a href={page.path}>{page.label}</a>
    {/each}
    <a href="/feedback">フィードバック</a>
  </nav>
</footer>

<style>
  .site-footer {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    align-items: center;
    justify-content: space-between;
    padding: 0.75rem 1rem;
    border-top: 1px solid #ddd;
  }
  nav {
    display: flex;
    gap: 1rem;
  }
</style>
