<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";
  let {
    label,
    labelSuffix,
    description,
    showDescriptionOnError = false,
    error,
    value = $bindable(""),
    ...props
  }: Omit<HTMLInputAttributes, "value" | "class" | "id"> & {
    label: string;
    labelSuffix?: import("svelte").Snippet;
    description?: string | import("svelte").Snippet;
    showDescriptionOnError?: boolean;
    error?: string;
    value?: string;
  } = $props();
  const id = $props.id();
</script>

<div data-invalid={!!error || undefined} class="textfield flex min-w-0 flex-col gap-2">
  <label class="label text-[13px] font-[650] text-ink" for={id}>
    {label}{@render labelSuffix?.()}
  </label>
  <input
    {...props}
    {id}
    class:cursor-pointer={props.readonly}
    class:bg-surface-muted={props.readonly}
    class="input input--primary box-border h-auto min-h-12 w-full min-w-0 rounded-control border border-solid border-input bg-surface-input px-[13px] py-[10px] text-base text-ink shadow-none placeholder:text-muted focus-visible:outline-[3px] focus-visible:outline-focus focus-visible:outline-offset-2 disabled:bg-surface-muted disabled:text-muted data-[invalid=true]:border-danger"
    bind:value
    aria-invalid={!!error}
    data-invalid={!!error || undefined}
    aria-describedby={error || description ? id + "-details" : undefined}
  />
  {#if error || description}
    <div id="{id}-details">
      {#if description && (!error || showDescriptionOnError)}<div
          data-slot="description"
          class="description text-xs text-muted"
        >
          {#if typeof description === "string"}{description}{:else}{@render description()}{/if}
        </div>{/if}
      {#if error}
        <div
          role="alert"
          data-slot="field-error"
          data-visible="true"
          class="field-error text-xs text-danger"
        >
          {error}
        </div>
      {/if}
    </div>
  {/if}
</div>
