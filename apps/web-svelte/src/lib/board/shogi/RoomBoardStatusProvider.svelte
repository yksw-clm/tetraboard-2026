<script lang="ts">
  import type { Snippet } from "svelte";
  import { provideBoardStatus } from "./context.ts";
  let props: { status?: Snippet; overlay?: Snippet; children: Snippet } = $props();
  provideBoardStatus({
    get status() {
      return props.status;
    },
    get overlay() {
      return props.overlay;
    },
  });
</script>

{@render props.children()}
