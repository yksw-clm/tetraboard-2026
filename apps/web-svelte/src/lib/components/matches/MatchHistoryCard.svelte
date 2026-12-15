<script lang="ts">
  import type { ComponentProps } from "svelte";
  import MatchHistoryView from "./MatchHistoryView.svelte";
  import { matchHistoryGroups } from "./matchHistoryGroups.ts";
  let props: Omit<ComponentProps<typeof MatchHistoryView>, "groups"> = $props();
</script>

<MatchHistoryView {...props} groups={matchHistoryGroups(props.match)} />
