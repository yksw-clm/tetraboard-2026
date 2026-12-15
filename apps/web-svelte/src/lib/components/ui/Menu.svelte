<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Item } from "./focus.ts";
  import Popup from "./Popup.svelte";
  let props: {
    items: readonly Item[];
    label: string;
    disabled?: boolean;
    onaction: (value: string) => void;
    option?: Snippet<[Item]>;
  } = $props();
</script>

<Popup {...props} />
