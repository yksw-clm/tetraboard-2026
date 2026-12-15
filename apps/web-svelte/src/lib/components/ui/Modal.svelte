<script lang="ts">
  import { getContext, type Snippet } from "svelte";
  import { appThemeClasses, modalDefaultClass, type AppTheme } from "../../appTheme.ts";
  import Icon from "./Icon.svelte";
  import { mayDismiss } from "./focus.ts";
  let {
    open = $bindable(false),
    title,
    theme,
    busy = false,
    dismissible = true,
    compact = false,
    compactHeader = false,
    body = $bindable(),
    scrollBody = false,
    onrequestclose,
    onclose,
    children,
    footer,
  }: {
    open?: boolean;
    title: string;
    theme?: AppTheme;
    busy?: boolean;
    dismissible?: boolean;
    compact?: boolean;
    compactHeader?: boolean;
    body?: HTMLDivElement;
    scrollBody?: boolean;
    onrequestclose?: () => void;
    onclose?: () => void;
    children: Snippet;
    footer?: Snippet;
  } = $props();
  const id = $props.id();
  let dialog: HTMLDialogElement;
  let panel: HTMLDivElement;
  let lastFocus: HTMLElement | undefined;
  let opener: HTMLElement | undefined;
  const defaultClass = getContext<string | undefined>(modalDefaultClass);
  $effect(() => {
    if (open && !dialog.open) {
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
      dialog.showModal();
      if (
        !panel.contains(document.activeElement) ||
        document.activeElement?.matches(".modal__close-trigger")
      )
        panel.focus({ preventScroll: true });
    }
    if (!open && dialog.open) dialog.close();
    if (open && !busy && document.activeElement === document.body) {
      if (lastFocus && dialog.contains(lastFocus) && !lastFocus.matches(":disabled"))
        lastFocus.focus({ preventScroll: true });
      else panel.focus({ preventScroll: true });
    }
  });
  function dismiss() {
    if (!mayDismiss(busy, dismissible)) return;
    if (onrequestclose) onrequestclose();
    else dialog.close();
  }
</script>

<dialog
  bind:this={dialog}
  aria-labelledby={id}
  aria-busy={busy}
  class={[
    "app-modal app-theme modal__backdrop modal__backdrop--opaque m-0 h-lvh min-h-full max-h-none max-w-none items-start bg-modal-backdrop bg-none p-0 text-ink backdrop-blur-none not-open:hidden",
    theme && theme !== "default" ? appThemeClasses[theme] : defaultClass,
  ]}
  oncancel={(event) => {
    if (onrequestclose || !mayDismiss(busy, dismissible)) event.preventDefault();
    if (onrequestclose) dismiss();
  }}
  onfocusin={(event) => {
    if (event.target instanceof HTMLElement) lastFocus = event.target;
  }}
  onclick={(event) => {
    if (event.target === dialog) dismiss();
  }}
  onclose={() => {
    if (dialog.open) return;
    if (document.activeElement === document.body || dialog.contains(document.activeElement))
      opener?.focus({ preventScroll: true });
    open = false;
    onclose?.();
  }}
>
  <div class="modal__container h-[var(--visual-viewport-height,100dvh)] p-4">
    <div
      bind:this={panel}
      tabindex="-1"
      data-placement="center"
      class={[
        "modal__dialog modal__dialog--scroll-inside outline-none relative box-border min-h-0 w-full max-h-[calc(var(--visual-viewport-height,100dvh)-32px)] overscroll-contain rounded-dialog border border-solid border-line bg-white p-7 text-ink shadow-dialog [@media(max-width:650px)]:px-5 [@media(max-width:650px)]:py-6",
        scrollBody ? "flex flex-col overflow-hidden" : "overflow-y-auto",
        compact ? "modal__dialog--md max-w-[480px]" : "modal__dialog--lg max-w-[500px]",
      ]}
    >
      <div
        class={[
          "modal__header flex min-h-8 shrink-0 flex-row items-center justify-between gap-3 pr-11",
          compactHeader ? "mb-1" : "mb-3",
        ]}
      >
        <h2
          {id}
          class="modal__heading m-0 text-[22px] leading-normal [@media(max-width:650px)]:text-xl"
        >
          {title}
        </h2>
        {#if dismissible}
          <button
            type="button"
            class="modal__close-trigger close-button absolute top-3 right-3 grid size-11 min-h-11 min-w-11 place-items-center rounded-control border-0 bg-surface-muted p-0 text-muted enabled:hover:bg-surface-hover focus-visible:outline-[3px] focus-visible:outline-focus focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-50"
            aria-label="閉じる"
            disabled={busy}
            onclick={dismiss}
          >
            <Icon name="close" />
          </button>
        {/if}
      </div>
      <div
        bind:this={body}
        class={[
          "modal__body modal__body--scroll-inside",
          scrollBody ? "min-h-0 shrink overflow-y-auto overscroll-contain" : "shrink-0",
          compactHeader && "mt-0",
        ]}
      >
        {@render children()}
      </div>
      {#if footer}<div class="mt-4 flex shrink-0 border-0 border-t border-solid border-line pt-4">
          {@render footer()}
        </div>{/if}
    </div>
  </div>
</dialog>
