<script lang="ts">
  import type { Snippet } from "svelte";
  import type { GameId, PlayerProfile, PlayerProfileTarget, RoomMode } from "@tetraboard/protocol";
  import { appThemeClasses, gameThemes } from "#lib/appTheme.ts";
  import { positionPopup } from "../ui/positionPopup.ts";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import { useProfiles } from "./profiles.svelte.ts";

  let {
    target,
    showRating = true,
    playerCard,
    localProfile,
    game,
    mode,
    label,
    class: className,
    children,
  }: {
    target?: PlayerProfileTarget | null;
    showRating?: boolean;
    playerCard?: "name" | "avatar";
    localProfile?: PlayerProfile;
    game: GameId;
    mode: RoomMode;
    label: string;
    class?: string;
    children: Snippet;
  } = $props();
  const avatarClass = $derived(playerCard === "avatar" && "relative block size-full");
  const profiles = useProfiles();
  const id = $props.id();
  const active = $derived(profiles?.active.id === id);
  const pinned = $derived(active && profiles.active.pinned);
  let anchor = $state<HTMLButtonElement>()!;
  let card = $state<HTMLElement>()!;
  let timer: ReturnType<typeof setTimeout>;
  let suppressed = false;
  let hovered = false;
  let cardHovered = false;

  function open(pin: boolean) {
    clearTimeout(timer);
    if (!pin && (suppressed || profiles.active.pinned)) return;
    profiles.active.id = id;
    profiles.active.pinned = pin;
  }
  function close(restore = false, suppress = false) {
    clearTimeout(timer);
    suppressed = suppress;
    cardHovered = false;
    if (active) {
      profiles.active.id = undefined;
      profiles.active.pinned = false;
    }
    if (restore) anchor.focus({ preventScroll: true });
  }
  function leave() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (
        !pinned &&
        !hovered &&
        !cardHovered &&
        document.activeElement !== anchor &&
        !card?.contains(document.activeElement)
      )
        close();
    }, 150);
  }
  const key = $derived(JSON.stringify([game, mode, target]));
  $effect(() => {
    void key;
    return () => close();
  });
  $effect(() => {
    if (!active || !card) return;
    const panel = card;
    panel.showPopover();
    const position = () => positionPopup(anchor, panel, "bottom");
    position();
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    function outside(event: Event) {
      if (
        !(event.target instanceof Node) ||
        (!panel.contains(event.target) &&
          (event.type === "scroll" || !anchor.contains(event.target)))
      )
        close(false, true);
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close(pinned, true);
    }
    document.addEventListener("keydown", escape, true);
    for (const type of ["scroll", "pointerdown", "click"])
      document.addEventListener(type, outside, true);
    return () => {
      observer.disconnect();
      document.removeEventListener("keydown", escape, true);
      for (const type of ["scroll", "pointerdown", "click"])
        document.removeEventListener(type, outside, true);
    };
  });
  $effect(() => {
    if (pinned) card?.focus({ preventScroll: true });
  });
</script>

{#if !profiles || target === null}
  <span class={[avatarClass, className]}>{@render children()}</span>
{:else}
  <button
    type="button"
    bind:this={anchor}
    data-slot={playerCard ? "button" : undefined}
    class={[
      playerCard && "button button--md button--primary",
      "m-0",
      avatarClass || "h-auto",
      "min-h-0 min-w-0 rounded-none border-0 bg-transparent p-0 text-inherit font-inherit text-left cursor-pointer focus-visible:outline-[3px] focus-visible:outline-focus focus-visible:outline-offset-2",
      className,
    ]}
    aria-label={label + "のプレイヤー情報"}
    aria-expanded={active}
    aria-controls={active ? id : undefined}
    onpointerenter={(e) => {
      if (e.pointerType === "touch") return;
      if (document.activeElement !== anchor) suppressed = false;
      hovered = true;
      clearTimeout(timer);
      timer = setTimeout(() => open(false), 300);
    }}
    onpointerleave={() => {
      hovered = false;
      leave();
    }}
    onfocus={() => open(false)}
    onblur={() => {
      if (!hovered) suppressed = false;
      leave();
    }}
    onclick={() => open(true)}
  >
    {@render children()}
  </button>
  {#if active}
    <section
      {id}
      bind:this={card}
      popover="manual"
      aria-label={label + "のプレイヤー情報"}
      tabindex="-1"
      class={[
        "app-theme fixed inset-auto m-0 z-50 box-border w-[280px] max-w-[calc(100vw-32px)] overflow-x-hidden overflow-y-auto overscroll-contain rounded-panel border border-solid border-line bg-white p-4 text-ink shadow-dialog outline-none",
        appThemeClasses[gameThemes[game]],
      ]}
      onpointerenter={() => {
        cardHovered = true;
        clearTimeout(timer);
      }}
      onpointerleave={() => {
        cardHovered = false;
        leave();
      }}
      onfocusin={() => clearTimeout(timer)}
      onfocusout={leave}
    >
      <div class="absolute right-4 top-4">
        <Button
          appearance="quiet"
          size="compact"
          class="size-8 min-h-8! min-w-8 rounded-full! p-0!"
          label="プレイヤー情報を閉じる"
          onclick={() => close(true, true)}
        >
          <Icon name="close" class="size-4" />
        </Button>
      </div>
      {#await import("./PlayerProfileCard.svelte") then profile}
        <profile.default {showRating} {target} {localProfile} {game} {mode} />
      {/await}
    </section>
  {/if}
{/if}
