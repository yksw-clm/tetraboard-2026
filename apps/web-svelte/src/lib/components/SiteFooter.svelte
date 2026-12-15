<script lang="ts">
  import PrivacyLinks from "./PrivacyLinks.svelte";
  import { footerLinks } from "../navigation.ts";
  import type { Snippet } from "svelte";

  let { links = footerLinks, children }: { links?: typeof footerLinks; children?: Snippet } = $props();
</script>

<footer
  data-sveltekit-reload
  class="border-t border-solid border-lobby-footer-line pt-[14px] pb-5 text-center text-xs text-muted"
>
  <div class="mb-3 flex flex-wrap items-center justify-center gap-3">
    {@render children?.()}
    {#each links as item}<a
        href={item.href}
        class="inline-flex min-h-11 items-center text-brand underline"
      >
        {item.label}
      </a>{/each}
  </div>
  <PrivacyLinks />
  <p class="mt-3">© 2026 chaossi · TetraBoard</p>
</footer>
