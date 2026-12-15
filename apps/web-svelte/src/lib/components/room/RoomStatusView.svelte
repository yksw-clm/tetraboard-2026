<script lang="ts">
  import type { Snippet } from "svelte";
  import RoomStatusCard from "./RoomStatusCard.svelte";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  let {
    turn,
    message,
    replay,
    children,
  }: {
    turn?: { name: string; self: boolean; inCheck?: boolean };
    message?: string;
    replay?: Snippet;
    children: Snippet;
  } = $props();
  const id = $props.id();
  let open = $state(false);
</script>

{#snippet status()}
  <RoomStatusCard
    class={`[@media(min-width:360px)]:[&>button]:min-w-16 [@media(min-width:768px)]:[&>button]:min-w-[84px] ${open && replay ? "rounded-t-none" : ""}`}
  >
    <div
      role="status"
      class={turn && (!turn.self || turn.inCheck) ? "flex min-w-0 flex-1 items-center text-sm font-bold" : "sr-only"}
    >
      {#if message}{message}{:else if turn?.self}あなたの番です。{:else if turn}<span
          class="truncate"
        >
          {turn.name}
        </span><span class="shrink-0">の番です。</span>{/if}
      {#if turn?.inCheck}<span class="ml-1 shrink-0 text-danger">王手</span>{/if}
    </div>
    {@render children()}
    {#if replay}
      <Button
        appearance="secondary"
        size="compact"
        expanded={open}
        controls={id}
        hasPopup={false}
        onclick={() => (open = !open)}
      >
        棋譜<Icon name="chevronDown" class={open ? "size-3" : "size-3 rotate-180"} />
      </Button>
    {/if}
  </RoomStatusCard>
{/snippet}
{#if replay}
  <div class="col-start-1 row-start-2 flex min-w-0 flex-col">
    {@render status()}
    <div {id} hidden={!open} class="order-first mx-[2px] min-w-0">
      {#if open}{@render replay()}{/if}
    </div>
  </div>
{:else}
  {@render status()}
{/if}
