<script lang="ts">
  import Icon, { type IconName } from "./Icon.svelte";
  let {
    title,
    description,
    icon,
    onclick,
  }: { title: string; description: string; icon: IconName; onclick: () => void } = $props();
</script>

<div class="card card--default rounded-panel bg-white text-ink p-0 border-0 shadow-none">
  <button
    type="button"
    {onclick}
    class="button button--md button--primary inline-flex min-h-[42px] text-[15px] shrink-0 items-center border border-solid transition-colors duration-150 cursor-pointer focus-visible:outline-[3px] focus-visible:outline-focus focus-visible:outline-offset-4 motion-reduce:transition-none border-line bg-white [&:hover:not(:disabled)]:border-line-hover [&:hover:not(:disabled)]:bg-surface-hover w-full h-auto justify-start whitespace-normal gap-4 min-w-0 py-[14px] px-6 rounded-panel text-left text-ink font-normal leading-[1.6] shadow-panel hover:border-action-card-line-hover hover:shadow-action-card-hover [@media(max-width:650px)]:px-[18px] [@media(max-width:650px)]:gap-[13px]"
  >
    <span
      class="grid place-items-center shrink-0 size-11 rounded-[13px] text-brand-hover bg-action-card-icon"
    >
      <Icon name={icon} />
    </span>
    <span class="flex-1 min-w-0">
      <strong class="block text-base [@media(max-width:650px)]:text-[15px]">{title}</strong><span
        class="block mt-[3px] text-muted text-xs"
      >
        {description}
      </span>
    </span>
    <Icon name="arrow" class="text-action-card-arrow" />
  </button>
</div>
