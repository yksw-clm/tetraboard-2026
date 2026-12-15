<script lang="ts">
  import { useBoardAppearance } from "./boardAppearance.svelte.ts";
  import type { Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import RoomBoardStatusProvider from "#lib/board/RoomBoardStatusProvider.svelte";
  import Icon from "../ui/Icon.svelte";
  import Tabs from "../ui/Tabs.svelte";
  let {
    compactDesktop = false,
    myTurn = false,
    board,
    info,
    status,
    chat,
    replay,
    overlay,
    mobileBoardStatus,
    statusBelowBoard = false,
    showChatTab = true,
    tab = $bindable("board"),
  }: {
    compactDesktop?: boolean;
    myTurn?: boolean;
    board: Snippet;
    info: Snippet;
    status: Snippet<[boolean]>;
    chat?: Snippet;
    replay?: Snippet;
    overlay?: Snippet;
    mobileBoardStatus?: Snippet;
    statusBelowBoard?: boolean;
    showChatTab?: boolean;
    tab?: string;
  } = $props();
  const wide = new MediaQuery("(min-width: 1280px)");
  const tablet = new MediaQuery("(min-width: 768px)");
  const desktop = $derived(compactDesktop ? tablet.current : wide.current);
  const items = $derived([
    { value: "board", label: "盤面" },
    { value: "room", label: "ルーム" },
    ...(showChatTab && chat ? [{ value: "chat", label: "チャット" }] : []),
  ]);
  const appearance = useBoardAppearance();
  $effect(() => appearance?.setVisible(desktop || tab === "board"));
</script>

{#snippet desktopStatus()}{@render status(true)}{/snippet}
{#if desktop}
  <div
    class="flex-1 min-w-0 min-h-0 p-3 gap-3 grid grid-cols-[minmax(0,1fr)_360px] grid-rows-[minmax(0,1fr)]"
  >
    <section
      class="min-w-0 min-h-0 [container-type:size] overflow-auto relative flex flex-col gap-2"
      aria-label="盤面とプレイヤー"
    >
      <div class="flex-1 min-w-0 min-h-0 [container-type:size] overflow-auto">
        <RoomBoardStatusProvider status={statusBelowBoard ? desktopStatus : undefined} {overlay}>
          {@render board()}
        </RoomBoardStatusProvider>
      </div>
      {@render replay?.()}
    </section>
    <div class="min-w-0 min-h-0 flex flex-col gap-3 overflow-y-auto overscroll-contain">
      <section class="min-w-0 shrink-0" aria-label="ルーム">{@render info()}</section>
      {#if !statusBelowBoard}{@render desktopStatus()}{/if}
      {#if chat}<section class="min-w-0 min-h-[140px] flex-1 shrink-0" aria-label="チャット">
          {@render chat()}
        </section>{/if}
    </div>
  </div>
{:else}
  <Tabs
    {items}
    keepMounted
    label="ルームの表示"
    bind:value={tab}
    class="flex-1 min-w-0 min-h-0 grid grid-cols-1 grid-rows-[minmax(0,1fr)_auto_auto] gap-2 pt-[6px] px-3 pb-[max(6px,env(safe-area-inset-bottom))] [@media(max-width:767px)]:pt-1 [@media(max-width:767px)]:px-1 [@media(max-width:767px)]:pb-[max(4px,env(safe-area-inset-bottom))] [@media(max-width:767px)]:gap-[6px] [&_[role=tab]]:h-full [&_[role=tab]]:text-xs [&_[role=tab]]:p-2"
    listClass="col-start-1 row-start-3 w-full h-12"
    panelClass={(key) =>
      `col-start-1 row-start-1 p-0 [&[hidden]]:hidden ${key === "board" ? "[container-type:size] overflow-auto relative" : "overflow-y-auto [@media(max-width:767px)]:p-[2px]"}`}
  >
    {#snippet after()}{@render status(false)}{/snippet}
    {#snippet tabLabel(item)}
      <Icon
        name={item.value === "room" ? "user" : item.value === "chat" ? "chat" : "board"}
        class="size-4"
      />{item.label}
      {#if item.value === "board" && myTurn && tab !== "board"}<span
          class="rounded-full bg-[#fff0cc] px-1 text-[10px] font-bold text-[#805000]"
          aria-hidden="true"
        >
          手番
        </span>{/if}
    {/snippet}
    {#snippet children(active)}
      {#if active === "board"}
        <RoomBoardStatusProvider status={mobileBoardStatus} {overlay}>{@render board()}</RoomBoardStatusProvider>
      {:else if active === "room"}{@render info()}
      {:else}{@render chat?.()}{/if}
    {/snippet}
  </Tabs>
{/if}
