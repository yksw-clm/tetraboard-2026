<script lang="ts">
  import { untrack } from "svelte";
  import type { PlayerAppearance, PlayerProfileTarget } from "@tetraboard/protocol";
  import { frameTarget, watchAvatarFrame } from "./avatarFrames.ts";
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
  const source = $derived(
    appearance.kind === "human" && !appearance.retired ? frameTarget(target) : undefined,
  );
  const key = $derived(JSON.stringify(source));
  $effect(() => {
    frame = undefined;
    if (key)
      return watchAvatarFrame(
        untrack(() => source!),
        (value) => (frame = value),
      );
  });
</script>

{#if appearance.kind === "cpu"}
  <span
    title="CPU"
    aria-hidden="true"
    class={["grid place-items-center shrink-0 rounded-full bg-[#e0edff] text-[#376597]", className]}
    ><Icon name="robot" /></span
  >
{:else}
  <Avatar
    src={appearance.avatarUrl}
    {frame}
    {label}
    class={className + (label ? "" : " bg-[#e1e6e3]! text-[#7a8880]!")}
  />
{/if}
