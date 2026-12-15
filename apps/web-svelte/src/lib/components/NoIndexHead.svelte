<script lang="ts">
  let { title = "TetraBoard" }: { title?: string } = $props();
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="robots" content="noindex,follow" />
  <meta property="og:site_name" content="TetraBoard" />
</svelte:head>
