<script lang="ts">
  import type { Snippet } from "svelte";
  let {
    checked = $bindable(false),
    label,
    disabled = false,
    description,
    children,
  }: {
    label: string;
    checked?: boolean;
    disabled?: boolean;
    description?: string;
    children?: Snippet;
  } = $props();
  const id = $props.id();
</script>

<label
  class="switch switch--md w-full [--switch-control-bg-checked:var(--color-brand)] [--switch-control-bg-checked-hover:var(--color-brand-hover)]"
  data-selected={checked || undefined}
  data-disabled={disabled || undefined}
>
  <input
    class="sr-only peer"
    type="checkbox"
    role="switch"
    aria-label={label}
    aria-describedby={description ? id : undefined}
    bind:checked
    {disabled}
  />
  <span
    data-slot="switch-content"
    class="switch__content w-full min-h-12 justify-between gap-2 rounded-control text-sm peer-focus-visible:outline-solid peer-focus-visible:outline-focus"
  >
    <span class="flex items-center gap-2">
      <span class="label text-ink [@media(max-width:359px)]:text-[13px]">
        {label}
      </span>{@render children?.()}
    </span>
    <span class="switch__control"><span class="switch__thumb"></span></span>
  </span>
  {#if description}<span
      {id}
      data-slot="description"
      class="description ps-0 text-sm leading-relaxed text-muted"
    >
      {description}
    </span>{/if}
</label>
