<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";
  import Popup from "../ui/Popup.svelte";
  import Button from "../ui/Button.svelte";
  let {
    frames,
    index = $bindable(),
    footer = false,
  }: {
    frames: readonly { label: string; accessibleLabel?: string }[];
    index: number;
    footer?: boolean;
  } = $props();
  const items = $derived(
    frames.map((frame, i) => ({
      value: String(i),
      label: frame.label,
      accessibleLabel: frame.accessibleLabel,
    })),
  );
  const last = $derived(frames.length - 1);
  function select(next: number) {
    if (Number.isInteger(next) && next >= 0 && next <= last) index = next;
  }
  const mobile = new MediaQuery("(max-width: 767px)");
  const inStatus = $derived(!footer && mobile.current);
  const stepClasses = $derived(
    inStatus
      ? "basis-10 w-10 min-w-10 h-[38px]! min-h-[38px]! p-0! text-base! text-brand!"
      : "basis-8 w-8 min-w-8 h-[34px]! min-h-[34px]! p-0! text-brand!",
  );
</script>

<div
  aria-label="棋譜"
  class={[
    !inStatus &&
      "card card--default rounded-panel text-ink shadow-panel p-1 border border-solid border-line rounded-xl bg-[#ffffffed] shadow-none",
    "flex flex-row items-center gap-1 min-w-0",
    inStatus
      ? "w-full"
      : footer
        ? "self-end w-[310px] shrink-0"
        : "w-[min(100%,320px)] justify-self-center",
  ]}
>
  <Button
    label="棋譜を1つ戻る"
    size="compact"
    appearance="quiet"
    class={stepClasses}
    disabled={index <= 0}
    onclick={() => select(index - 1)}
  >
    ←
  </Button>
  <div
    class="select select--primary flex-1 min-w-0 [&_.label]:sr-only [&_button>span:first-child]:truncate [&_button>span:first-child]:min-w-0 [&_button>span:first-child]:flex-1 [&_button>span:first-child]:leading-5 [&_.list-box-item]:min-h-[34px]!"
  >
    <Popup
      select
      placement="top"
      label="棋譜の局面"
      {items}
      value={String(index)}
      onaction={(value) => select(Number(value))}
      triggerClass={`select__trigger w-full min-w-0 px-2 py-0 items-center bg-surface-muted ${inStatus ? "h-[38px] min-h-[38px] text-sm" : "h-[34px] min-h-[34px] text-[13px]"}`}
      popoverClass="min-w-[200px] max-w-[calc(100dvw_-_16px)] max-h-[min(360px,60dvh)]! overflow-auto text-[13px] [&_[role=listbox]]:max-h-[min(350px,55dvh)] [&_[role=listbox]]:overflow-y-auto"
    />
  </div>
  <Button
    label="棋譜を1つ進む"
    size="compact"
    appearance="quiet"
    class={stepClasses}
    disabled={index >= last}
    onclick={() => select(index + 1)}
  >
    →
  </Button>
</div>
