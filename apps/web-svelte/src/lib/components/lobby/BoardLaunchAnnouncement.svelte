<script lang="ts">
  import { page } from "$app/state";
  import type { GameId } from "@tetraboard/protocol/games";
  import { session } from "#lib/client/session.svelte.ts";
  let { game, blocked, accepting }: { game: GameId; blocked: boolean; accepting: boolean | null } =
    $props();
  const key = "tetraboard:board-launch:seen";
  const events = ["pointerdown", "keydown", "wheel", "click", "focusin"];
  const selector = 'dialog[open],[role="dialog"],[role="alertdialog"]';
  function seen() {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return true;
    }
  }
  function foreground() {
    return document.visibilityState === "visible" && document.hasFocus();
  }
  function occupied(own?: Element | null) {
    const active = document.activeElement;
    return (
      (active && active !== document.body && !own?.contains(active)) ||
      [...document.querySelectorAll(selector)].some((d) => d !== own)
    );
  }
  let visible = $state(foreground());
  let closed = $state(seen());
  let shown = $state(false);
  let Dialog = $state<typeof import("./BoardLaunchDialog.svelte").default>();
  const excluded = $derived(
    blocked ||
      !!page.url.hash ||
      page.url.searchParams.get("matchmaking") === "1" ||
      page.url.searchParams.has("guestMerge"),
  );
  function cancel() {
    if (!shown) closed = true;
  }
  $effect(() => {
    if (closed || shown) return;
    if (excluded || accepting === false || occupied()) {
      cancel();
      return;
    }
    const sync = () => (visible = foreground());
    const storage = (e: StorageEvent) => {
      if ((e.key === key || e.key === null) && seen()) cancel();
    };
    const interaction = (e: Event) => {
      if (
        e.type === "focusin" &&
        e.target instanceof Element &&
        e.target.closest("dialog")?.querySelector("[data-board-launch-dialog]")
      )
        return;
      cancel();
    };
    const observer = new MutationObserver(() => {
      if (occupied(document.querySelector("[data-board-launch-dialog]")?.closest("dialog")))
        cancel();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    for (const event of events)
      document.addEventListener(event, interaction, { capture: true, passive: true });
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("blur", sync);
    window.addEventListener("storage", storage);
    return () => {
      observer.disconnect();
      for (const event of events) document.removeEventListener(event, interaction, true);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("blur", sync);
      window.removeEventListener("storage", storage);
    };
  });
  $effect(() => {
    if (
      closed ||
      shown ||
      excluded ||
      !visible ||
      !accepting ||
      session.current.status === "loading" ||
      session.current.status === "error"
    )
      return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    void import("./BoardLaunchDialog.svelte")
      .then((m) => {
        if (alive)
          timer = setTimeout(() => {
            if (occupied() || seen()) cancel();
            else if (foreground()) Dialog = m.default;
          }, 0);
      })
      .catch(cancel);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  });
  function display(el: HTMLElement) {
    const own = el.closest("dialog");
    if (!own || closed || excluded || !foreground() || occupied(own) || seen()) {
      cancel();
      return;
    }
    try {
      localStorage.setItem(key, "1");
      shown = true;
    } catch {
      cancel();
    }
  }
</script>

{#if Dialog && !closed}<Dialog {game} ondisplay={display} onclose={() => (closed = true)} />{/if}
