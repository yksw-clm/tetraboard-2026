<script lang="ts">
  import { untrack } from "svelte";
  import type { PlayerAppearance, PlayerProfileTarget } from "@tetraboard/protocol";

  import Icon from "../ui/Icon.svelte";
  import Avatar from "../ui/Avatar.svelte";

  let {
    appearance,
    target,
    class: className,
    label,
  }: {
    appearance: PlayerAppearance;
    target?: PlayerProfileTarget | null;
    class: string;
    label?: string;
  } = $props();
  let frame = $state<"gold">();
  const source = $derived(appearance.kind === "human" && !appearance.retired ? target : undefined);
  const key = $derived(JSON.stringify(source ?? undefined));
  $effect(() => {
    frame = undefined;
    if (!key) return;
    const value = untrack(() => source);
    let active = true;
    let stop: (() => void) | undefined;
    void import("./avatarFrames.ts").then(({ frameTarget, watchAvatarFrame }) => {
      const id = frameTarget(value);
      if (active && id) stop = watchAvatarFrame(id, (value) => (frame = value));
    });
    return () => {
      active = false;
      stop?.();
    };
  });
</script>

{#if appearance.kind === "cpu"}
  <span
    title="CPU"
    aria-hidden="true"
    class={["grid place-items-center shrink-0 rounded-full bg-[#e0edff] text-[#376597]", className]}
  >
    <Icon name="robot" />
  </span>
{:else}
  <Avatar
    src={appearance.avatarUrl}
    {frame}
    {label}
    class={className + (label ? "" : " bg-[#e1e6e3]! text-[#7a8880]!")}
  />
{/if}
