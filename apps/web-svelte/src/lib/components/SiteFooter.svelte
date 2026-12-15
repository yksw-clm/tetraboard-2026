<script lang="ts">
  import { footerLinks, legalLinks } from "../navigation.ts";
</script>

<footer
  data-sveltekit-reload
  class="border-t border-solid border-lobby-footer-line pt-[14px] pb-5 text-center text-xs text-muted"
>
  <div class="mb-3 flex flex-wrap items-center justify-center gap-3">
    {#each footerLinks as item}<a
        href={item.href}
        class="inline-flex min-h-11 items-center text-brand underline"
      >
        {item.label}
      </a>{/each}
  </div>
  <nav aria-label="規約とプライバシー" class="flex flex-wrap justify-center gap-4 text-sm">
    {#each legalLinks as item}<a href={item.path} class="text-brand underline">
        {item.label}
      </a>{/each}
  </nav>
  <p class="mt-3">© 2026 chaossi · TetraBoard</p>
</footer>
