<script lang="ts">
  import { publicLegalPages as legalLinks } from "@tetraboard/protocol/legal-pages";
  let { newTab = false }: { newTab?: boolean } = $props();
</script>

<nav
  data-sveltekit-reload
  aria-label="規約とプライバシー"
  class="flex flex-wrap justify-center gap-4 text-sm"
>
  {#each legalLinks as item}
    <a
      target={newTab ? "_blank" : undefined}
      rel={newTab ? "noopener noreferrer" : undefined}
      aria-label={newTab ? item.label + "（別タブで開きます）" : undefined}
      href={item.path}
      class="text-brand underline"
    >
      {item.label}
    </a>
  {/each}
</nav>
