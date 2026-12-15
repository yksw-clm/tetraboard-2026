<script lang="ts">
  import { onMount } from "svelte";
  import { session } from "../client/session.svelte.ts";
  import Toast from "../components/ui/Toast.svelte";
  import { useAppToastQueue } from "./toastContext.ts";
  const queue = useAppToastQueue();
  let entries = $state.raw(queue.visibleToasts);
  let heights = $state<Record<string, number>>({});
  let hover = $state(false);
  let focus = $state(false);
  let region: HTMLDivElement;
  const identity = $derived(
    session.current.status === "signed-in"
      ? (session.current.user.profileId ?? session.current.user.username)
      : null,
  );
  const visible = $derived(
    entries.filter(
      (item) => !item.content.accountIdentity || item.content.accountIdentity === identity,
    ),
  );
  onMount(() => {
    const sync = () => {
      entries = queue.visibleToasts.map((item) => ({ ...item }));
      if (!entries.length) {
        focus = false;
        hover = false;
      }
      for (const key of Object.keys(heights))
        if (!entries.some((item) => item.key === key)) delete heights[key];
    };
    const unsubscribe = queue.subscribe(sync);
    sync();
    const visibility = () => queue.pause("hidden", document.hidden);
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", visibility);
      queue.clear();
    };
  });
  $effect(() => {
    const owner = identity;
    if (!owner) return;
    let alive = true;
    let stop: (() => void) | undefined;
    void import("./watchBadges.ts").then((m) => {
      if (alive) stop = m.watchBadges(queue, owner);
    });
    return () => {
      alive = false;
      stop?.();
    };
  });
  $effect(() => queue.pause("hover", hover));
  $effect(() => queue.pause("focus", focus));
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.altKey && event.code === "KeyT" && visible.length) {
      event.preventDefault();
      region.focus();
    } else if (event.key === "Escape" && region.contains(document.activeElement)) {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      hover = false;
      focus = false;
    }
  }}
/>
<div
  bind:this={region}
  tabindex="-1"
  role="region"
  aria-label="通知"
  onpointerenter={() => (hover = true)}
  onpointerleave={() => (hover = false)}
  onfocusin={() => (focus = true)}
  onfocusout={() => (focus = false)}
>
  {#each visible as item, i (item.key)}
    <Toast
      {...item.content}
      onclose={() => queue.close(item.key)}
      index={i}
      exiting={item.exiting}
      expanded={focus || hover}
      bind:height={() => heights[item.key] ?? 0, (value) => (heights[item.key] = value)}
      frontHeight={heights[visible[0]!.key] ?? 0}
      offset={visible.slice(0, i).reduce((sum, t) => sum + (heights[t.key] ?? 0) + 12, 0)}
    />
  {/each}
</div>
