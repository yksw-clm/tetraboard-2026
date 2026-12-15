<script lang="ts">
  import { onMount, untrack, tick } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import {
    boardPostMetadata,
    boardPostPath,
    renderDiscussionForumPostingJsonLd,
  } from "@tetraboard/protocol/board-pages";
  import { publicLegalPages } from "@tetraboard/protocol/legal-pages";
  import { gameThemes, appThemeClasses } from "../../appTheme.ts";
  import type { LobbyGame } from "../../../params/lobbyGame.ts";
  import { Board } from "./board.svelte.ts";
  import { lookup } from "./visits.svelte.ts";
  import type { Timeline, Detail } from "./api.ts";
  import Entry from "./Entry.svelte";
  import Seo from "../Seo.svelte";
  import Button from "../ui/Button.svelte";
  import Missing from "./Missing.svelte";
  let {
    game,
    number,
    initial,
    origin,
    indexable,
    viewer,
    currentPage,
  }: {
    game: LobbyGame | null;
    number: number | null;
    initial: Timeline | Detail | null;
    origin: string;
    indexable: boolean;
    viewer: string;
    currentPage: { draft?: import("./draft.svelte.ts").Draft };
  } = $props();
  let mounted = $state(false);
  let mobile = $state(false);
  const board = untrack(() => {
    const state = page.state as { boardVisit?: string; boardSource?: string };
    const visit =
      typeof window === "undefined"
        ? undefined
        : lookup(number === null ? state.boardVisit : state.boardSource, viewer);
    return new Board(
      game,
      number,
      initial,
      viewer,
      number === null && game && visit && !window.matchMedia("(max-width: 767px)").matches
        ? undefined
        : visit,
      (game) => back(game, true),
    );
  });
  const themeGame = $derived(board.detail?.post.gameId ?? game);
  const linkClass = "text-brand underline underline-offset-2 wrap-anywhere";
  const metadata = $derived(board.first && boardPostMetadata(origin, board.first.post));
  onMount(() => {
    mounted = true;
    const media = window.matchMedia("(max-width: 767px)");
    const sync = () => (mobile = media.matches);
    sync();
    media.addEventListener("change", sync);
    void board.start();

    return () => {
      media.removeEventListener("change", sync);
      board.destroy();
    };
  });
  async function restore() {
    if (board.source !== board.visit) return;
    if (game && mobile) await import("./MobileHeader.svelte");
    await tick();
    if (board.current) window.scrollTo(0, board.visit.scroll);
  }
  function save() {
    const key = board.visit.remember(page.url.href);
    return goto(page.url.href, {
      shallow: true,
      replace: true,
      state: { ...page.state, boardVisit: key },
    });
  }
  function open(event: MouseEvent) {
    if (
      (game && !mobile) ||
      event.defaultPrevented ||
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const path = (event.currentTarget as HTMLAnchorElement).href;
    event.preventDefault();
    void save().then(() =>
      goto(path, { state: { boardSource: board.visit.key, scrollToTop: true } }),
    );
  }
  function destination(id: GameId) {
    return board.source?.game === id ? board.source.url : gameCatalog[id].lobbyPath + "/posts";
  }
  function back(id: GameId, replace = false) {
    const visit = board.source?.game === id ? board.source : undefined;
    void goto(destination(id), {
      replace,
      state: visit ? { boardVisit: visit.key } : { scrollToTop: true },
    }).then(() => {
      if (visit && page.url.href === visit.url) window.scrollTo(0, visit.scroll);
    });
  }
</script>

{#if board.first && metadata}
  <Seo
    {origin}
    {indexable}
    noindex={!board.first.indexable || board.first.post.status === "deleted"}
    title={metadata.title}
    description={metadata.description}
    path={boardPostPath(board.first.post.publicNumber)}
    game={board.first.post.gameId}
  />
{/if}
<svelte:head>
  {#if board.first && metadata}
    {#if board.first.post.status === "published"}{@html renderDiscussionForumPostingJsonLd(
        metadata.canonical,
        board.first.post,
        board.first.replies,
      )}{/if}
  {:else}
    <title>TetraBoard</title><meta name="robots" content="noindex,follow" /><meta
      property="og:site_name"
      content="TetraBoard"
    />{/if}
</svelte:head>
{#snippet composer()}
  {#if mounted && viewer !== "loading"}
    {#await import("./Composer.svelte") then module}
      <module.default {board} {mobile} {currentPage} {restore} />
    {/await}
  {/if}
{/snippet}
{#snippet retry()}
  <div class="flex flex-wrap items-center justify-center gap-3">
    <p role="alert">投稿を取得できませんでした。</p>
    <Button
      appearance="secondary"
      pending={board.pending === "retry"}
      disabled={!!board.pending}
      onclick={() => board.read(board.failure ?? "initial", true)}
    >
      再試行
    </Button>
  </div>
{/snippet}
{#snippet more()}
  {#if board.cursor}
    <Button
      appearance="secondary"
      class="justify-self-center"
      pending={board.pending === "more"}
      disabled={!!board.pending}
      onclick={() => board.read("more")}
    >
      もっと見る
    </Button>
  {/if}
  {#if board.failure}{@render retry()}{/if}
{/snippet}
{#if board.missing}
  <Missing />
{:else if number !== null && !board.detail}
  {#if board.failure}
    <Missing retry={() => board.read("initial", true)} />
  {:else}
    <main><p role="status">投稿を読み込んでいます…</p></main>
  {/if}
{:else}
  <div
    class={[
      "lobby-background text-ink flex-1",
      themeGame && appThemeClasses[gameThemes[themeGame]],
    ]}
  >
    <main
      class="mx-auto w-full max-w-[1148px] px-6 [@media(max-width:650px)]:px-5 py-8 [@media(max-width:767px)]:py-3"
    >
      <div class="mx-auto grid min-w-0 max-w-3xl gap-5 [@media(max-width:767px)]:gap-2.5">
        {#if board.detail}
          {@const { post, replies, serverTimeMs } = board.detail}
          {@const catalog = gameCatalog[post.gameId]}
          <nav aria-label="掲示板の移動" class="flex flex-wrap gap-x-4 gap-y-2">
            <a href={catalog.lobbyPath} class={linkClass}>{catalog.name}のロビーへ</a>
          </nav>
          <div class="flex items-center gap-2">
            <a
              aria-label="{catalog.name}の掲示板へ"
              class="inline-flex items-center justify-center rounded-control min-h-11 min-w-11 text-muted hover:bg-surface-muted"
              href={destination(post.gameId)}
              onclick={(e) => {
                if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                back(post.gameId);
              }}
            >
              {#if !mounted}<span class="sr-only">{catalog.name}の掲示板へ</span>{/if}
              <svg
                aria-hidden="true"
                class="size-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M19 12H5m7-7-7 7 7 7" />
              </svg>
            </a>
            <h1 class="text-2xl font-bold [@media(max-width:767px)]:text-xl">投稿の詳細</h1>
          </div>
          {#if board.removing}
            {#if board.failure}{@render retry()}{:else}<p role="status">
                投稿を読み込んでいます…
              </p>{/if}
          {:else}
            <div class="grid min-w-0 gap-3 [@media(max-width:767px)]:gap-2">
              <Entry item={post} {board} game={post.gameId} {serverTimeMs} />
              {#if post.replyCount || replies.length}
                <section
                  aria-labelledby={post.replyCount ? "board-replies-heading" : undefined}
                  aria-label={post.replyCount ? undefined : "返信"}
                  class="grid min-w-0 gap-2"
                >
                  {#if post.replyCount}<h2 id="board-replies-heading" class="text-sm font-bold">
                      返信 {post.replyCount} 件
                    </h2>{/if}
                  <div
                    class={[
                      "grid min-w-0 gap-2",
                      post.replyCount > 0 && "ml-3 border-l-2 border-solid border-line pl-3",
                    ]}
                  >
                    {#each replies as reply (reply.id)}
                      <Entry item={reply} {board} game={post.gameId} {serverTimeMs} />
                    {/each}
                  </div>
                </section>
              {/if}
            </div>
            {@render more()}
            {#if !mounted}
              <p role="status" data-startup-status>投稿を読み込んでいます…</p>
              <a data-startup-reload href={metadata?.canonical}>再読み込み</a>
              <nav aria-label="規約とプライバシー">
                {#each publicLegalPages as legal (legal.path)}<a href={legal.path}>{legal.label}</a>
                {/each}
              </nav>
            {/if}
            {#if post.status === "deleted"}<p class="text-sm text-muted">
                削除された投稿には返信できません。
              </p>{:else}{@render composer()}{/if}
          {/if}
        {:else}
          {#if game && mobile}
            {#await import("./MobileHeader.svelte") then header}<header.default
                {game}
                {save}
              />{/await}
          {:else if game}
            <div class="grid gap-2">
              <a href={gameCatalog[game].lobbyPath} class={linkClass}>
                {gameCatalog[game].name}のロビーへ
              </a>
              <h1 class="text-2xl font-bold">{gameCatalog[game].name}の掲示板</h1>
            </div>
          {:else}
            <h1 class="text-2xl font-bold [@media(max-width:767px)]:text-xl">全ゲームの掲示板</h1>
          {/if}
          {#if board.timeline}
            {@render composer()}
            {#if !board.timeline.posts.some((p) => p.status === "published" || p.replyCount || board.visit.checks.has(p.publicNumber))}<p
                class="text-muted"
              >
                まだ投稿はありません。
              </p>{/if}
            <div class="grid gap-3 [@media(max-width:767px)]:gap-2">
              {#each board.timeline.posts as post (post.id)}
                {@const check = board.visit.checks.get(post.publicNumber)}
                {#if check?.failed}
                  <div class="flex flex-wrap items-center justify-center gap-3">
                    <p role="alert">投稿を取得できませんでした。</p>
                    <Button
                      appearance="secondary"
                      disabled={board.busy}
                      label="投稿 {post.publicNumber} の取得を再試行"
                      onclick={check.retry}
                    >
                      再試行
                    </Button>
                  </div>
                {:else if post.status === "published" || post.replyCount}
                  <Entry
                    item={post}
                    {board}
                    game={post.gameId}
                    serverTimeMs={board.timeline.serverTimeMs}
                    {open}
                    showGame={!game}
                  />
                {/if}
              {/each}
            </div>
          {:else if !board.failure}<p role="status">掲示板を読み込んでいます…</p>{/if}
          {@render more()}
        {/if}
      </div>
    </main>
  </div>
{/if}
