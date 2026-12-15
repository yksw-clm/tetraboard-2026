<script lang="ts">
  import Icon from "./Icon.svelte";
  let { title, description, onclose }: { title: string; description: string; onclose: () => void } =
    $props();
</script>

<div
  class="toast-region toast-region--top z-[110000] [--toast-width:min(380px,calc(100vw-24px))] [&_.toast]:border [&_.toast]:border-solid [&_.toast]:border-line [&_.toast]:bg-white [&_.toast]:rounded-[14px] [&_.toast]:shadow-[0_5px_28px_#193d2926]"
>
  <div class="app-theme toast toast--top toast--default" data-frontmost="true">
    <div class="toast__content" role="status">
      <div class="toast__title">{title}</div>
      <div class="toast__description wrap-anywhere whitespace-pre-wrap">{description}</div>
    </div>
    <button
      type="button"
      class="toast__close-button close-button"
      data-slot="toast-close"
      aria-label="通知を閉じる"
      onclick={onclose}
    >
      <Icon name="close" class="size-3.5 sm:size-3" />
    </button>
  </div>
</div>
