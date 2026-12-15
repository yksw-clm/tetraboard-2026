<script lang="ts">
  import Icon from "./Icon.svelte";
  let {
    src,
    label = "",
    size,
    frame,
    playerCard,
    class: className = "size-9",
  }: {
    src?: string | null;
    label?: string;
    size?: number;
    frame?: "gold";
    playerCard?: "human" | "cpu";
    class?: string;
  } = $props();
  let failed = $state<string | null>();
</script>

<span
  data-testid={playerCard ? "player-avatar" : undefined}
  data-avatar-frame={playerCard ? frame : undefined}
  aria-hidden={playerCard ? true : undefined}
  title={playerCard === "cpu" ? "CPU" : undefined}
  class={[
    "avatar avatar--md",
    playerCard
      ? "min-w-0 min-h-0 aspect-square rounded-full shrink-0"
      : "shrink-0 rounded-full bg-surface-hover text-ink",
    playerCard === "human" && "bg-[#e1e6e3] text-[#7a8880]",
    playerCard === "cpu" && "bg-[#e0edff] text-[#376597]",
    className,
    frame === "gold" && "avatar-frame-gold",
  ]}
  style:width={size ? size + "px" : undefined}
  style:height={size ? size + "px" : undefined}
>
  {#if src && src !== failed}
    <img
      class="avatar__image size-full object-cover"
      {src}
      alt={playerCard ? "" : label}
      onerror={() => (failed = src)}
    />
  {:else}
    <span
      class={playerCard
        ? "avatar__fallback avatar__fallback--default bg-transparent text-inherit"
        : "avatar__fallback avatar__fallback--default grid size-full place-items-center"}
      role={playerCard ? undefined : "img"}
      aria-label={playerCard ? undefined : label || "ユーザー"}
    >
      <Icon
        name={playerCard === "cpu" ? "robot" : "user"}
        class={playerCard ? "block size-5" : undefined}
      />
    </span>
  {/if}
</span>
