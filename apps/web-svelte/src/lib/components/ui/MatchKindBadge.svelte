<script lang="ts">
  import type { MatchKind } from "@tetraboard/protocol";
  const presentations = {
    rated: { label: "レート戦", color: "bg-[#eaf2ff] text-[#315e98]" },
    tournament: { label: "大会戦", color: "bg-[#f2ebff] text-[#6c409a]" },
    normal: { label: "通常対局", color: "bg-surface-muted text-muted" },
    unknown: { label: "種別不明", color: "bg-surface-muted text-muted" },
  } satisfies Record<MatchKind, { label: string; color: string }>;
  let { kind = "unknown" }: { kind?: MatchKind } = $props();
  const presentation = $derived(presentations[kind]);
</script>

<span
  aria-label={`対局種別: ${presentation.label}`}
  class={[
    "inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-semibold whitespace-nowrap",
    presentation.color,
  ]}
>
  {presentation.label}
</span>
