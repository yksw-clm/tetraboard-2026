<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { boardStatus } from "./context.ts";
  let {
    children,
    ref = $bindable(),
    hasNotice = false,
    style,
    ...props
  }: HTMLAttributes<HTMLDivElement> & { ref?: HTMLDivElement; hasNotice?: boolean } = $props();
  const context = boardStatus();
  let card = $state<HTMLDivElement>();
  let space = $state(56);
  $effect(() => {
    const element = card;
    if (!element) return;
    const measure = () => {
      space = (Math.ceil(element.getBoundingClientRect().height) || 48) + 8;
    };
    measure();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  });
</script>

<div
  {...props}
  bind:this={ref}
  data-with-status={context.status ? true : undefined}
  {style}
  style:--board-status-space={context.status ? `${space}px` : null}
  style:--board-min-size={context.status ? "0px" : null}
  style:--board-notice-space={context.status && hasNotice ? "25px" : null}
>
  {@render children?.()}
  {#if context.overlay}
    <div class="[grid-area:board] z-[1] place-self-center pointer-events-none">
      {@render context.overlay()}
    </div>
  {/if}
  {#if context.status}
    <div
      bind:this={card}
      class={`col-start-1 col-end-[-1] ${hasNotice ? "row-start-5" : "row-start-4"} justify-self-center w-[max(320px,var(--shogi-board-width,var(--board-size)))] max-w-full min-w-0`}
    >
      {@render context.status()}
    </div>
  {/if}
</div>
