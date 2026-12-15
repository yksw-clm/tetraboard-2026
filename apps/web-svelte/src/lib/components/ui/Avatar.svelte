<script lang="ts">
  import Icon from "./Icon.svelte";
  let {
    src,
    label = "",
    size,
    frame,
    class: className = "size-9",
  }: {
    src?: string | null;
    label?: string;
    size?: number;
    frame?: "gold";
    class?: string;
  } = $props();
  let failed = $state<string | null>();
</script>

<span
  class={[
    "avatar avatar--md shrink-0 rounded-full bg-surface-hover text-ink",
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
      alt={label}
      onerror={() => (failed = src)}
    />
  {:else}
    <span
      class="avatar__fallback avatar__fallback--default grid size-full place-items-center"
      role="img"
      aria-label={label || "ユーザー"}
    >
      <Icon name="user" />
    </span>
  {/if}
</span>
