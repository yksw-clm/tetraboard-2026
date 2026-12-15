<script lang="ts">
  import Button from "./Button.svelte";
  import Icon from "./Icon.svelte";

  let { list, label, content }: { list?: HTMLElement; label: string; content: unknown[] } =
    $props();
  let left = $state(false);
  let right = $state(false);
  $effect(() => {
    const element = list;
    if (!element || !content.length) {
      left = right = false;
      return;
    }
    function update() {
      if (!element) return;
      left = element.scrollLeft > 1;
      right = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    const frame = requestAnimationFrame(update);
    element.addEventListener("scroll", update);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      element.removeEventListener("scroll", update);
    };
  });
  function scroll(direction: number) {
    list?.scrollBy({
      left: direction * list.clientWidth * 0.75,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }
</script>

{#each [-1, 1] as direction}
  {#if direction < 0 ? left : right}
    <Button
      appearance="secondary"
      size="compact"
      label={`${label}を${direction < 0 ? "左" : "右"}へスクロール`}
      class={`absolute! top-1/2 z-20 size-11 min-h-11! min-w-11 -translate-y-1/2 rounded-full! p-0! shadow-panel ${direction < 0 ? "left-0" : "right-0"}`}
      onclick={() => scroll(direction)}
    >
      <Icon name="arrow" class={direction < 0 ? "rotate-180" : ""} />
    </Button>
  {/if}
{/each}
