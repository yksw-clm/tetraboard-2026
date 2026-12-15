<script lang="ts">
  import Chip from "../ui/Chip.svelte";
  let {
    rank,
    label,
    class: className = "text-xs",
  }: {
    rank: number;
    label?: string;
    class?: string;
  } = $props();
  const colors = [
    "",
    "bg-[#fff0ba] text-[#896315]",
    "bg-[#e0edff] text-[#376597]",
    "bg-[#f5e5d9] text-[#99633d]",
    "bg-[#e9ecef] text-[#62717b]",
  ];
</script>

<Chip
  class={`h-[22px] py-[2px] px-1 rounded-[6px] font-bold whitespace-nowrap shrink-0 ${colors[rank]} ${className}`}
>
  {label ?? rank + "位"}
</Chip>
