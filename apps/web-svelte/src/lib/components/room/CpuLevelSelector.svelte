<script lang="ts">
  import Button from "../ui/Button.svelte";
  let {
    label,
    level = $bindable(),
    disabled = false,
    pendingLevel,
  }: { label: string; level: 1 | 2; disabled?: boolean; pendingLevel?: 1 | 2 } = $props();
</script>

<div class="flex rounded-lg bg-surface-muted p-[2px]" role="group" aria-label={label}>
  {#each [1, 2] as const as value}
    <Button
      size="compact"
      appearance="quiet"
      class="text-[11px]! h-6! min-h-6! min-w-[38px] bg-transparent hover:bg-surface-hover rounded-[6px]! py-[2px]! px-2! text-muted aria-pressed:bg-white aria-pressed:shadow-[0_1px_4px_#2138271a] aria-pressed:text-brand"
      pressed={level === value}
      {disabled}
      pending={pendingLevel === value}
      onclick={() => (level = value)}
    >
      Lv{value}
    </Button>
  {/each}
</div>
