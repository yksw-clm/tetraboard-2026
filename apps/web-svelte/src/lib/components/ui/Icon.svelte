<script lang="ts" module>
  // 線のアイコン（24×24 の viewBox）。モックの各画面で使っている形を集める。
  const strokePaths = {
    share: ["M12 3v12", "M8 7l4-4 4 4", "M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"],
    chat: ["M5 18l-1.5 3 4-1.5A9 9 0 1 0 5 18z"],
    menu: ["M4 7h16M4 12h16M4 17h16"],
    close: ["M6 6l12 12M18 6L6 18"],
    check: ["M5 12l5 5 9-10"],
    bell: ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"],
    exit: ["M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4", "M10 16l-4-4 4-4", "M6 12h10"],
    home: ["M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"],
    trophy: ["M7 4h10v5a5 5 0 0 1-10 0z", "M12 14v3M8.5 20h7l-1-3h-5z"],
    cup: ["M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"],
    grid: ["M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"],
    board: ["M4 5h16v11H8l-4 4z"],
  } as const;

  export type IconName = keyof typeof strokePaths | "more" | "star";
</script>

<script lang="ts">
  let {
    name,
    size = 22,
    strokeWidth = 2,
  }: { name: IconName; size?: number; strokeWidth?: number } = $props();
</script>

{#if name === "more"}
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="12" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="19" cy="12" r="1.8" />
  </svg>
{:else if name === "star"}
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    stroke="currentColor"
    stroke-width="2"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
  </svg>
{:else}
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width={strokeWidth}
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {#each strokePaths[name] as d (d)}
      <path {d} />
    {/each}
  </svg>
{/if}
