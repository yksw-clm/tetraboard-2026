<script lang="ts">
  import type { MatchKind } from "@tetraboard/protocol";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import MatchKindBadge from "../ui/MatchKindBadge.svelte";
  let {
    label,
    matchKind,
    rotationDegrees,
    onRotate,
    hideLabelOnMobile = false,
  }: {
    label: "観戦中" | "棋譜閲覧中";
    matchKind?: MatchKind;
    rotationDegrees: 90 | 180;
    onRotate: () => void;
    hideLabelOnMobile?: boolean;
  } = $props();
  const title = $derived("盤面を時計回りに" + rotationDegrees + "度回転");
</script>

<div class="ml-auto flex shrink-0 items-center gap-1.5">
  {#if matchKind}<MatchKindBadge kind={matchKind} />{/if}
  <span
    class={[
      "text-muted text-xs whitespace-nowrap",
      hideLabelOnMobile && "[@media(max-width:767px)]:hidden",
    ]}
  >
    {label}
  </span>
  <span {title} class="shrink-0">
    <Button
      label={title}
      onclick={onRotate}
      appearance="secondary"
      size="compact"
      class="size-[38px]! min-w-[38px] p-0!"
    >
      <Icon name="rotateClockwise" size={22} />
    </Button>
  </span>
</div>
