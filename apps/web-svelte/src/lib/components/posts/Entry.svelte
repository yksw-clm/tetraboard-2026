<script module lang="ts">
  const options = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  } as const;
  const tokyo = new Intl.DateTimeFormat("ja-JP", { ...options, timeZone: "Asia/Tokyo" });
  const local = new Intl.DateTimeFormat("ja-JP", options);
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import { boardPostPath } from "@tetraboard/protocol/board-presentation";
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import { formatMatchDate } from "../matches/matchDatePresentation.ts";
  import type { Entry } from "./api.ts";
  import type { Board } from "./board.svelte.ts";
  import Card from "../ui/Card.svelte";
  import Body from "./Body.svelte";
  import Attachment from "./Attachment.svelte";
  import Author from "./Author.svelte";
  import Actions from "./Actions.svelte";
  import { touch, control } from "./reaction.ts";
  let {
    item,
    board,
    game,
    serverTimeMs,
    open,
    showGame = false,
  }: {
    item: Entry;
    board: Board;
    game: GameId;
    serverTimeMs: number;
    open?: (e: MouseEvent) => void;
    showGame?: boolean;
  } = $props();
  const post = $derived("status" in item ? item : null);
  const path = $derived(post && open ? boardPostPath(post.publicNumber) : undefined);
  const date = $derived(new Date(item.postedAtMs));
  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });
  const exact = $derived((mounted ? local : tokyo).format(date));
</script>

{#snippet time()}
  <time class="text-xs text-muted" datetime={date.toISOString()} title={exact}>
    {mounted && (open || !post) ? formatMatchDate(item.postedAtMs, serverTimeMs) : exact}
  </time>
{/snippet}
{#snippet timestamp()}
  {#if path}<a
      href={path}
      onclick={open}
      class="no-underline before:absolute before:inset-0 before:z-[1] before:rounded-panel focus-visible:outline-none focus-visible:before:outline-3 focus-visible:before:outline-focus focus-visible:before:outline-offset-2"
    >
      <span class="sr-only">投稿の詳細 </span>{@render time()}
    </a>
  {:else}{@render time()}{/if}
{/snippet}
{#snippet count()}
  <svg
    class="pointer-events-none size-5 shrink-0 align-middle motion-safe:transition-transform motion-safe:duration-100 motion-safe:group-hover/reaction:scale-110 motion-safe:group-active/reaction:scale-90 motion-safe:group-data-[touch-pressed]/reaction:scale-90"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M21 11a8 8 0 0 1-8 8H8l-5 3V11a9 9 0 0 1 18 0Z" />
  </svg>
  <span aria-hidden="true">{post?.replyCount}</span><span class="sr-only">
    返信 {post?.replyCount} 件
  </span>
{/snippet}
{#snippet replies()}
  {#if path}<a
      href={path}
      onclick={open}
      {...touch}
      class="{control} relative z-10 text-ink-secondary no-underline"
    >
      {@render count()}
    </a>
  {:else if post}<span class="inline-flex items-center gap-1 text-xs text-ink-secondary">
      {@render count()}
    </span>{/if}
{/snippet}
<article class={["min-w-0 wrap-anywhere", open && "relative isolate"]}>
  <Card compact wrapContent={false}>
    {#if "status" in item && item.status === "deleted"}
      <p class="font-semibold text-muted">削除された投稿</p>
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
        {@render timestamp()}{@render replies()}
      </div>
    {:else}
      <header class="flex flex-wrap items-center justify-between gap-2">
        <Author author={item.author} {game} />
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          {#if showGame}<span class="text-xs font-semibold text-muted">
              {gameCatalog[game].name}
            </span>{/if}
          {@render timestamp()}
        </div>
      </header>
      <Body text={item.text} links={item.links} media={board.media} {path} {open} />
      {#if item.attachment}<Attachment media={board.media} attachment={item.attachment} />{/if}
      <Actions {item} {board} {game} {replies} />
    {/if}
  </Card>
</article>
