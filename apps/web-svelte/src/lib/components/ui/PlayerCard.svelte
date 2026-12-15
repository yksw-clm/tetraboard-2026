<script lang="ts">
  import type { Snippet } from "svelte";
  import Avatar from "./Avatar.svelte";
  import Badge from "./Badge.svelte";
  import Icon from "./Icon.svelte";
  let {
    name,
    position,
    src,
    avatar,
    rank,
    nameContent,
    shogi = false,
    standard = false,
    connected,
    host = false,
    score,
    clock,
    current = false,
    self = false,
  }: {
    position?: "top" | "bottom" | "left" | "right";
    name?: string;
    src?: string;
    avatar?: Snippet;
    rank?: Snippet;
    nameContent?: Snippet;
    shogi?: boolean;
    standard?: boolean;
    connected?: boolean;
    host?: boolean;
    score?: Snippet;
    clock?: { text: string; byoyomi: boolean; urgent: boolean } | null;
    current?: boolean;
    self?: boolean;
  } = $props();
  const seatClasses = {
    top: "[grid-area:top]",
    bottom: "[grid-area:bottom]",
    left: "[grid-area:left]",
    right: "[grid-area:right]",
  };
  function fit(box: HTMLElement) {
    const content = box.firstElementChild;
    if (!(content instanceof HTMLElement)) return;
    const resize = () => {
      const availableWidth = box.getBoundingClientRect().width;
      if (availableWidth === 0) return;
      content.style.fontSize = "";
      const naturalWidth = content.getBoundingClientRect().width;
      const fontSize = Number.parseFloat(getComputedStyle(content).fontSize);
      if (naturalWidth <= availableWidth) return;
      let upper = fontSize * (availableWidth / naturalWidth);
      content.style.fontSize = `${upper}px`;
      // フォントによって字幅は文字サイズに比例しないため、実測で収まりを確かめます。
      if (content.getBoundingClientRect().width <= availableWidth) return;
      let lower = 0;
      for (let index = 0; index < 10; index++) {
        const candidate = (lower + upper) / 2;
        content.style.fontSize = `${candidate}px`;
        if (content.getBoundingClientRect().width <= availableWidth) lower = candidate;
        else upper = candidate;
      }
      content.style.fontSize = `${lower}px`;
    };

    resize();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(resize);
    });
    observer.observe(box);
    observer.observe(content);
    return {
      destroy: () => {
        observer.disconnect();
        cancelAnimationFrame(frame);
      },
    };
  }
</script>

<div
  role="group"
  data-testid="player-card"
  aria-label={name
    ? name + (self ? "、あなた" : "") + (host ? "、ホスト" : "") + (current ? "、手番" : "")
    : "空席"}
  class={[
    position && seatClasses[position],
    "card card--default rounded-panel border border-solid [container-type:inline-size] grid grid-cols-[32px_minmax(0,1fr)] grid-rows-[20px_22px] content-center gap-x-2 gap-y-[2px] py-[6px] px-2 w-[var(--seat-width)] h-[var(--player-height)] justify-self-center rounded-lg! overflow-visible [@media(max-width:767px)]:py-px [@media(max-width:767px)]:px-[6px] [@media(max-width:767px)]:gap-x-1 [@media(max-width:767px)]:grid-cols-[26px_minmax(0,1fr)]",
    standard &&
      "grid-cols-[40px_minmax(0,1fr)]! grid-rows-[22px_24px]! [@media(max-width:767px)]:grid-cols-[32px_minmax(0,1fr)]!",
    name ? "bg-white text-ink" : "bg-[#e9ede9] text-muted shadow-none",
    self
      ? shogi
        ? "shadow-[0_0_0_1px_#d5b35d2b]"
        : "shadow-[0_0_0_1px_#8ec4a62b]"
      : name && "shadow-[0_2px_5px_#203b2210]",
    current
      ? "border-[color:var(--turn-border)] outline-solid outline-[length:var(--turn-outline)] outline-[color:var(--turn-border)] outline-offset-[calc(0px_-_var(--turn-outline))] after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:opacity-0 after:shadow-[0_0_9px_2px_var(--turn-glow)] motion-safe:after:animate-[room-turn-glow_var(--turn-glow-duration)_ease-in-out_infinite] [--turn-border:#bd7721] [--turn-outline:1px] [--turn-glow:#ed9b2e] [--turn-glow-duration:2.4s]"
      : self
        ? shogi
          ? "border-[#d5b35d]"
          : "border-[#81b99d]"
        : "border-line",
  ]}
>
  <span
    data-testid="player-avatar-slot"
    class={[
      "badge-anchor col-start-1 row-span-2 self-center size-8 min-w-8 min-h-8 [@media(max-width:767px)]:size-[26px] [@media(max-width:767px)]:min-w-[26px] [@media(max-width:767px)]:min-h-[26px]",
      standard &&
        "size-10! min-w-10! min-h-10! [@media(max-width:767px)]:size-8! [@media(max-width:767px)]:min-w-8! [@media(max-width:767px)]:min-h-8!",
    ]}
  >
    {#if avatar}{@render avatar()}{:else}<Avatar {src} class="size-full" />{/if}
    {#if connected !== undefined}<Badge {connected} />{/if}
  </span>
  <div
    data-testid="player-name"
    use:fit
    class="col-start-2 row-start-1 min-w-0 overflow-clip whitespace-nowrap self-center leading-5"
  >
    <span
      class={[
        "inline-flex w-max items-center font-bold align-middle",
        standard ? "text-base [@media(max-width:767px)]:text-sm" : "text-sm leading-[1.3]",
      ]}
    >
      {#if nameContent}{@render nameContent()}{:else}{name || "空席"}{/if}{#if host}<span
          class="inline-flex ml-[0.28em] text-[#b58a28]"
          title="ホスト"
        >
          <Icon name="crown" class="size-[1em]" />
        </span>{/if}
    </span>
  </div>
  <div
    class="col-start-2 row-start-2 min-w-0 grid grid-cols-[54px_minmax(0,1fr)] items-center gap-[3px] [@container(max-width:160px)]:grid-cols-[40px_minmax(0,1fr)] [@container(max-width:160px)]:gap-[2px]"
  >
    <span data-testid="player-score-slot" class="flex items-center min-w-0 h-[22px]">
      {@render score?.()}
    </span>
    <span data-testid="player-time-slot" class="flex justify-end items-center min-w-0 h-[22px]">
      {#if rank}
        {@render rank()}
      {:else if clock}
        <span
          aria-label={`${clock.byoyomi ? "秒読み" : "持ち時間"} ${clock.text}`}
          class={[
            "tabular-nums font-normal whitespace-nowrap text-xl leading-none [@media(max-width:767px)]:text-lg [@container(max-width:112px)]:text-sm",
            clock.urgent ? "text-[#b82733]" : clock.byoyomi ? "text-[#a97c0b]" : "text-ink",
          ]}
        >
          {clock.text}
        </span>
      {/if}
    </span>
  </div>
</div>
