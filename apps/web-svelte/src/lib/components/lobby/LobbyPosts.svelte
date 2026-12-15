<script lang="ts">
  import { onDestroy } from "svelte";
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import {
    boardAuthorUsernameHeader,
    boardTimelineSchema,
    boardLikeResultSchema,
    type BoardPublishedPost,
  } from "@tetraboard/protocol/board";
  import { boardPostPath } from "@tetraboard/protocol/board-presentation";
  import { session, latestSessionCheck } from "#lib/client/session.svelte.ts";
  import { gameThemes } from "#lib/appTheme.ts";
  import { playerPagePath } from "../players/playerProfileQuery.ts";
  import PlayerAvatar from "../players/PlayerAvatar.svelte";
  import { formatMatchDate } from "../matches/matchDatePresentation.ts";
  import SectionHeading from "../ui/SectionHeading.svelte";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import Popup from "../ui/Popup.svelte";
  import Card from "../ui/Card.svelte";
  import Modal from "../ui/Modal.svelte";
  import SkeletonCard from "../ui/SkeletonCard.svelte";
  import BoardLaunchAnnouncement from "./BoardLaunchAnnouncement.svelte";
  let { game, mobile, blocked }: { game: GameId; mobile: boolean; blocked: boolean } = $props();
  const path = $derived(gameCatalog[game].lobbyPath + "/posts");
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
  const viewer = $derived(
    JSON.stringify([
      user?.profileId ?? user?.username,
      user?.isGuest,
      user?.profileCompleted,
      user?.viewerRef,
      user?.entryRef,
    ]),
  );
  const waiting = $derived(session.current.status === "loading");
  let posts = $state<BoardPublishedPost[]>();
  let now = $state(0);
  let accepting = $state<boolean | null>(null);
  let error = $state(false);
  let confirm = $state<BoardPublishedPost>();
  let link = $state(false);
  let pending = $state(false);
  let message = $state<{ id: string; text: string }>();
  let copy = $state<{ id: string; text: string }>();
  let active: AbortController | undefined;
  let sent = false;
  const loadError = "投稿を取得できませんでした。";
  function observe(section: HTMLElement) {
    if (sent || !window.IntersectionObserver) return;
    const observer = new window.IntersectionObserver((entries) => {
      if (sent || !entries.some((e) => e.isIntersecting)) return;
      sent = true;
      observer.disconnect();
      const url = "/api/board-preview-views";
      const body = JSON.stringify({ game });
      try {
        if (typeof navigator.sendBeacon === "function")
          navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
        else
          void fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
            keepalive: true,
          }).catch(() => {});
      } catch {
        /* 計測できなくても閲覧は続けます。 */
      }
    });
    observer.observe(section);
    return { destroy: () => observer.disconnect() };
  }
  async function load(refresh = false) {
    if (active) return;
    if (!refresh) {
      error = false;
      accepting = null;
    }
    const controller = new AbortController();
    active = controller;
    try {
      const response = await fetch("/api" + path + "?includeAttachments=1", {
        cache: "no-store",
        headers: { [boardAuthorUsernameHeader]: "1" },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      if (!response.ok) throw response;
      const data = boardTimelineSchema.parse(await response.json());
      if (controller.signal.aborted) return;
      posts = data.posts.filter((post) => post.status === "published").slice(0, 3);
      accepting = data.acceptingPosts;
      now = data.serverTimeMs;
      error = false;
    } catch {
      if (!controller.signal.aborted) {
        error = true;
        if (!refresh) accepting = false;
      }
    } finally {
      if (active === controller) active = undefined;
    }
  }
  $effect(() => {
    void viewer;
    active?.abort();
    active = undefined;
    confirm = posts = message = copy = undefined;
    link = pending = error = false;
    accepting = null;
    if (!waiting) void load();
  });
  onDestroy(() => active?.abort());
  async function write(post: BoardPublishedPost, remove = false) {
    if (active || waiting || latestSessionCheck()?.pending) return;
    const { id, liked, likeCount } = post;
    message = undefined;
    if (session.current.status === "error") {
      message = { id, text: "ログイン状態を確認できません。再試行してください。" };
      return;
    }
    if (!user || user.isGuest) {
      if (!remove) link = true;
      return;
    }
    if (!user.profileCompleted) {
      message = { id, text: "プロフィールの初回設定を完了するといいねできます。" };
      return;
    }
    const controller = new AbortController();
    active = controller;
    pending = true;
    if (!remove) {
      post.liked = !liked;
      post.likeCount = Math.max(0, likeCount + (liked ? -1 : 1));
    }
    let failure = remove ? "投稿を削除できませんでした。" : "いいねを更新できませんでした。";
    try {
      const result = await fetch("/api/posts/" + encodeURIComponent(id) + (remove ? "" : "/like"), {
        method: remove || liked ? "DELETE" : "PUT",
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      if (!result.ok) {
        const body = (await result.json()) as { message?: unknown } | null;
        if (typeof body?.message === "string") failure = body.message;
        throw result;
      }
      controller.signal.throwIfAborted();
      if (remove) {
        posts = posts?.filter((p) => p.id !== id);
        confirm = undefined;
        active = undefined;
        await load(true);
      } else Object.assign(post, boardLikeResultSchema.parse(await result.json()));
    } catch {
      if (!controller.signal.aborted) {
        Object.assign(post, { liked, likeCount });
        message = { id, text: failure };
      }
    } finally {
      if (active === controller) active = undefined;
      if (!controller.signal.aborted) pending = false;
    }
  }
  async function action(value: string, post: BoardPublishedPost) {
    if (value === "delete") {
      message = undefined;
      confirm = post;
      return;
    }
    const id = post.id;
    try {
      await navigator.clipboard.writeText(
        new URL(boardPostPath(post.publicNumber), window.location.origin).href,
      );
      copy = { id, text: "リンクをコピーしました。" };
    } catch {
      copy = { id, text: "リンクをコピーできませんでした。" };
    }
  }
</script>

{#if !mobile}
  <section
    use:observe
    aria-labelledby="lobby-post-preview-title"
    class="min-w-0 [@media(min-width:768px)]:col-span-2 [@media(min-width:768px)]:col-start-1 [@media(min-width:768px)]:row-start-3"
  >
    <SectionHeading
      id="lobby-post-preview-title"
      title="みんなの投稿"
      description="{gameCatalog[game].name}の掲示板の新しい投稿です。"
    >
      {#if accepting}<Button appearance="primary" href={path}>投稿する</Button>{/if}
    </SectionHeading>
    {#if posts?.length}
      <ul class="m-0 grid list-none gap-2 p-0">
        {#each posts as post (post.id)}
          {@const detail = boardPostPath(post.publicNumber)}
          {@const author = post.author}
          {@const target = author.profileTarget}
          <li class="relative isolate min-w-0">
            <Card compact wrapContent={false}>
              <header class="flex min-w-0 items-center gap-2">
                {#snippet authorInfo()}<PlayerAvatar
                    appearance={{ kind: "human", avatarUrl: author.avatarUrl }}
                    {target}
                    class="size-9"
                  /><span class="min-w-0 truncate text-sm font-bold">{author.name}</span>{/snippet}
                {#if target?.source === "profile"}<a
                    class="flex min-w-0 max-w-full items-center gap-2 relative z-10 rounded-control text-ink no-underline hover:underline"
                    href={playerPagePath(
                      { profileId: target.profileId, username: author.username },
                      game,
                      "singles",
                    )}
                  >
                    {@render authorInfo()}
                  </a>
                {:else}<span class="flex min-w-0 max-w-full items-center gap-2">
                    {@render authorInfo()}
                  </span>{/if}
                <time
                  class="ml-auto shrink-0 text-xs text-muted"
                  datetime={new Date(post.postedAtMs).toISOString()}
                >
                  {formatMatchDate(post.postedAtMs, now)}
                </time>
              </header>
              <a
                href={detail}
                class="min-w-0 text-ink no-underline before:absolute before:inset-0 before:z-[1] before:rounded-panel focus-visible:outline-none focus-visible:before:outline-3 focus-visible:before:outline-focus"
              >
                <p class="line-clamp-3 whitespace-pre-wrap wrap-anywhere text-sm">{post.text}</p>
                {#if post.attachment}<p class="mt-1 text-xs text-muted">棋譜付き</p>{/if}
              </a>
              <div class="flex flex-wrap items-center gap-2">
                <a
                  href={detail}
                  class="relative z-10 inline-flex items-center gap-1 text-xs -my-1 min-h-11 min-w-11 justify-center px-2 text-ink-secondary no-underline"
                >
                  <Icon name="chat" class="size-5" /><span aria-hidden="true">
                    {post.replyCount}
                  </span><span class="sr-only">返信 {post.replyCount} 件</span>
                </a>
                <button
                  class={[
                    "relative z-10 inline-flex items-center gap-1 text-xs -my-1 min-h-11 min-w-11 cursor-pointer justify-center rounded-control border-0 bg-transparent aria-disabled:cursor-default px-2 focus-visible:outline-3 focus-visible:outline-focus focus-visible:outline-offset-2",
                    post.liked ? "text-danger" : "text-ink-secondary",
                  ]}
                  aria-label="いいね"
                  aria-pressed={post.liked}
                  aria-disabled={pending || waiting}
                  onclick={() => write(post)}
                >
                  <Icon
                    name="heart"
                    class={post.liked ? "size-5 fill-current" : "size-5"}
                  />{post.likeCount}
                </button>
                <Popup
                  label="投稿メニュー"
                  items={[
                    { value: "copy", label: "リンクをコピー" },
                    ...(post.own
                      ? [{ value: "delete", label: "削除", disabled: pending || waiting }]
                      : []),
                  ]}
                  onaction={(value) => action(value, post)}
                >
                  {#snippet triggerContent()}<Icon name="ellipsis" />{/snippet}
                </Popup>
                {#if copy?.id === post.id}<p
                    aria-live="polite"
                    class="basis-full text-right text-sm"
                  >
                    {copy.text}
                  </p>{/if}
              </div>
              {#if !confirm && message?.id === post.id}<p role="alert" class="text-sm text-danger">
                  {message.text}
                </p>{/if}
            </Card>
          </li>
        {/each}
      </ul>
    {:else if posts}<Card>
        <div class="flex flex-col gap-1 text-sm text-muted">
          <p>まだ投稿はありません。</p>
          {#if accepting}<p>対局の感想や気になる局面を、最初に投稿してみませんか。</p>{/if}
        </div>
      </Card>
    {:else if !error}<div class="grid gap-2">
        <p role="status" class="sr-only">投稿を読み込んでいます…</p>
        {#each [0, 1, 2] as _}<SkeletonCard class="h-36" />{/each}
      </div>{/if}
    {#if error}<div class="flex flex-col items-start gap-2">
        <p role="alert" class="text-sm text-danger">{loadError}</p>
        <Button appearance="secondary" size="compact" onclick={() => load(!!posts)}>再試行</Button>
      </div>{/if}
    <Button href={path} class="mt-2 w-full">掲示板をすべて見る</Button>
  </section>
{/if}
<BoardLaunchAnnouncement {game} {blocked} {accepting} />
{#if link}{#await import("./BoardLaunchDialog.svelte") then dialog}<dialog.default
      {game}
      link
      onclose={() => (link = false)}
    />{/await}{/if}
{#if confirm}
  <Modal
    title="投稿を削除しますか？"
    open
    compact
    theme={gameThemes[game]}
    busy={pending}
    onclose={() => (confirm = undefined)}
  >
    <p>削除すると元に戻せません。</p>
    {#if message}<p role="alert" class="text-danger">{message.text}</p>{/if}
    {#snippet footer()}<div class="flex flex-wrap gap-2">
        <Button appearance="secondary" disabled={pending} onclick={() => (confirm = undefined)}>
          キャンセル
        </Button><Button
          appearance="danger"
          {pending}
          disabled={pending || waiting || session.current.status === "error"}
          onclick={() => confirm && write(confirm, true)}
        >
          削除する
        </Button>
      </div>{/snippet}
  </Modal>
{/if}
