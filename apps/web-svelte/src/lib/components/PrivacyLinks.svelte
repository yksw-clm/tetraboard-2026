<script lang="ts">
  import { legalLinks } from "../navigation.ts";
</script>

<nav
  data-sveltekit-reload
  aria-label="規約とプライバシー"
  class="flex flex-wrap justify-center gap-4 text-sm"
>
  {#each legalLinks as item}
    <a href={item.path} class="text-brand underline">{item.label}</a>
  {/each}
</nav>
