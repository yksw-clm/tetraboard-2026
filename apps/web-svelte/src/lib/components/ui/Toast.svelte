<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import type { ToastContent } from "../../notifications/toastQueue.ts";
  import { appThemeClasses } from "../../appTheme.ts";
  let {
    title,
    description,
    theme = "default",
    centered = false,
    polite = false,
    onclose,
    index = 0,
    expanded = false,
    exiting = false,
    height = $bindable(0),
    frontHeight = 0,
    offset = 0,
  }: ToastContent & {
    onclose: () => void;
    index?: number;
    expanded?: boolean;
    exiting?: boolean;
    height?: number;
    frontHeight?: number;
    offset?: number;
  } = $props();
  let entering = $state(true);
  onMount(() => {
    const frame = requestAnimationFrame(() => (entering = false));
    return () => cancelAnimationFrame(frame);
  });
</script>

<div
  style:z-index={110000 - index}
  class="toast-region toast-region--top z-[110000] [--toast-width:min(380px,calc(100vw-24px))] [&_.toast]:border [&_.toast]:border-solid [&_.toast]:border-line [&_.toast]:bg-white [&_.toast]:rounded-[14px] [&_.toast]:shadow-[0_5px_28px_#193d2926]"
>
  <div
    class={["app-theme toast toast--top toast--default", appThemeClasses[theme]]}
    bind:offsetHeight={height}
    data-entering={entering}
    data-frontmost={index === 0}
    data-expanded={expanded}
    data-exiting={exiting}
    data-hidden={index >= 3}
    inert={exiting || index >= 3}
    style:z-index={exiting ? 0 : 100 - index}
    style:--front-height={frontHeight + "px"}
    style:--offset-expanded={offset + "px"}
    style:--offset-collapsed={index * 12 + "px"}
    style:--scale-collapsed={1 - index * 0.05}
  >
    <!-- React では HeroUI が上下の padding 込みの scrollHeight を content-box の高さに指定します。 -->
    <div
      class={["toast__content my-3", centered && "min-w-0 flex-1 items-center text-center"]}
      role={polite ? "status" : "alert"}
      aria-live={polite ? "polite" : "assertive"}
    >
      <div class="toast__title">
        {#if typeof title === "string"}{title}{:else}{@render title()}{/if}
      </div>
      <div class={["toast__description wrap-anywhere whitespace-pre-wrap", centered && "w-full"]}>
        {#if typeof description === "string"}{description}{:else if typeof description === "function"}{@render description()}{:else}{#await import("../../notifications/BadgeDetails.svelte") then { default: Details }}<Details
              {...description}
            />{/await}{/if}
      </div>
    </div>
    <button
      type="button"
      class="toast__close-button close-button"
      data-slot="toast-close"
      aria-label="通知を閉じる"
      onclick={onclose}
    >
      <Icon name="close" class="size-3.5 sm:size-3" />
    </button>
  </div>
</div>
