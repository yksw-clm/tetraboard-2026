<script lang="ts">
  import Spinner from "./Spinner.svelte";
  import type { Snippet } from "svelte";
  type Appearance = "primary" | "secondary" | "quiet" | "danger";
  type Size = "default" | "compact";

  const appearances = {
    primary:
      "border-transparent bg-primary text-primary-foreground shadow-action [&:hover:not(:disabled)]:bg-primary-hover data-[hovered=true]:bg-primary-hover",
    secondary:
      "border-line bg-white text-ink-secondary [&:hover:not(:disabled)]:border-line-hover [&:hover:not(:disabled)]:bg-surface-hover data-[hovered=true]:bg-surface-hover",
    quiet:
      "border-transparent bg-transparent text-muted [&:hover:not(:disabled)]:bg-surface-muted [&:hover:not(:disabled)]:text-ink data-[hovered=true]:bg-surface-muted",
    danger:
      "border-transparent bg-danger text-white [&:hover:not(:disabled)]:bg-danger-hover data-[hovered=true]:bg-danger-hover",
  } satisfies Record<Appearance, string>;
  const sizes = {
    default: "min-h-[42px] gap-[9px] px-[18px] py-2 text-[15px]",
    compact: "min-h-[38px] gap-[7px] px-[14px] py-2 text-[12px]",
  } satisfies Record<Size, string>;

  let {
    controls,
    label,
    expanded,
    hasPopup = expanded !== undefined,
    pressed,
    onfocus,
    onpointerenter,
    appearance,
    size = "default",
    href,
    reload = true,
    block = false,
    disabled = false,
    pending = false,
    type = "button",
    onclick,
    popovertarget,
    describedBy,
    children,
    class: className,
  }: {
    controls?: string;
    label?: string;
    pressed?: boolean;
    expanded?: boolean;
    hasPopup?: boolean;
    onfocus?: () => void;
    onpointerenter?: () => void;
    appearance?: Appearance;
    size?: Size;
    href?: string;
    reload?: boolean;
    block?: boolean;
    disabled?: boolean;
    pending?: boolean;
    type?: "button" | "submit" | "reset";
    popovertarget?: string;
    describedBy?: string;
    onclick?: (event: MouseEvent) => void;
    children: Snippet;
    class?: string;
  } = $props();
  const variant = $derived(appearance ?? (href ? "secondary" : "primary"));
  const classes = $derived([
    "inline-flex h-auto shrink-0 items-center justify-center rounded-control border border-solid font-[650] whitespace-nowrap no-underline transition-colors duration-150 cursor-pointer focus-visible:outline-[3px] focus-visible:outline-focus focus-visible:outline-offset-4 disabled:cursor-default disabled:opacity-50 data-[disabled=true]:cursor-default data-[disabled=true]:opacity-50 motion-reduce:transition-none relative data-[pending=true]:text-transparent! data-[pending=true]:[&>*:not([data-slot=pending-spinner])]:opacity-0",
    appearances[variant],
    sizes[size],
    block && "w-full",
    className,
  ]);
  function press(event: MouseEvent) {
    if (disabled || pending) event.preventDefault();
    else onclick?.(event);
  }
</script>

{#snippet content()}
  {@render children()}
  {#if pending}
    <span
      data-slot="pending-spinner"
      aria-hidden="true"
      class={[
        "pointer-events-none absolute inset-0 grid place-items-center",
        variant === "secondary" || variant === "quiet" ? "text-ink-secondary" : "text-white",
      ]}
    >
      <Spinner small />
    </span>
  {/if}
{/snippet}
{#if href}
  <a
    {href}
    data-sveltekit-reload={reload ? "" : undefined}
    class={classes}
    aria-label={label}
    aria-disabled={disabled || pending}
    aria-busy={pending}
    data-pending={pending}
    data-disabled={disabled}
    onclick={press}
  >
    {@render content()}
  </a>
{:else}
  <button
    {type}
    aria-pressed={pressed}
    aria-label={label}
    aria-controls={controls}
    aria-haspopup={hasPopup ? "dialog" : undefined}
    aria-expanded={expanded}
    {onfocus}
    {onpointerenter}
    {popovertarget}
    aria-describedby={describedBy}
    class={["button button--md button--primary", classes]}
    {disabled}
    data-pending={pending}
    aria-busy={pending}
    aria-disabled={disabled || pending}
    onclick={press}
  >
    {@render content()}
  </button>
{/if}
