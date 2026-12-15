<script lang="ts">
  let { class: className }: { class: string } = $props();
</script>

<div aria-hidden="true" class={["skeleton", className]}></div>
