<script lang="ts">
  import type { BoardLinkOccurrence } from "@tetraboard/protocol/board";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { near, type Media } from "./media.ts";
  import { formatMatchDate } from "../matches/matchDatePresentation.ts";
  let {
    text,
    links,
    media,
    path,
    open,
  }: {
    text: string;
    links: BoardLinkOccurrence[];
    media: Media;
    path?: string;
    open?: (event: MouseEvent) => void;
  } = $props();
  let paragraph: HTMLParagraphElement;
  let clipped = $state<boolean>();
  let nearby = $state(false);
  const show = $derived((!path || clipped === false) && links.length > 0);
  const anchor = "relative z-10 text-brand underline underline-offset-2 wrap-anywhere";
  const card =
    "relative z-10 w-fit max-w-full rounded-control border border-solid border-line bg-surface-muted px-3 py-2 text-sm text-brand hover:underline";
  $effect(() => {
    if (!path) return;
    void text;
    function measure() {
      const hidden = paragraph.scrollHeight > paragraph.clientHeight;
      const bottom = paragraph.getBoundingClientRect().bottom;
      for (const link of paragraph.querySelectorAll("a"))
        link.inert = hidden && link.getBoundingClientRect().top >= bottom;
      clipped = hidden;
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(paragraph);
    return () => observer.disconnect();
  });
</script>

<div class="relative">
  <p
    bind:this={paragraph}
    class={["whitespace-pre-wrap wrap-anywhere leading-relaxed", path && "line-clamp-5"]}
  >
    {#each links as link, i (link.start)}{text.slice(links[i - 1]?.end ?? 0, link.start)}<a
        href={link.url}
        class={anchor}
      >
        {link.url}
      </a>{/each}{text.slice(links.at(-1)?.end ?? 0)}
  </p>
  {#if show}<span
      use:near={() => (nearby = true)}
      aria-hidden="true"
      class="pointer-events-none absolute top-full left-0 size-px"
    ></span>{/if}
</div>
{#if path && clipped}<a href={path} onclick={open} class="{anchor} w-fit">続きを読む</a>{/if}
{#if show}
  <div class="grid gap-2 empty:hidden">
    {#each links as { link, url, start } (start)}
      {#if link?.kind === "room"}<a href={url} class={card}>ルーム {link.roomId}</a>
      {:else if nearby && link?.kind === "match"}
        {#await media.match(link.matchId) then record}
          <a href={url} class={card}>
            <span class="font-semibold">{gameCatalog[record.settings.game].name}</span>
            <time>{formatMatchDate(record.startedAtMs)}</time>
          </a>
        {:catch}{/await}
      {:else if nearby && link?.kind === "tournament"}
        {#await media.tournament(link.tournamentId) then name}<a href={url} class={card}>
            {name}
          </a>{:catch}{/await}
      {/if}
    {/each}
  </div>
{/if}
