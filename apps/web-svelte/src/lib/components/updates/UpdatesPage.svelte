<script lang="ts">
  import { refreshAll } from "$app/navigation";
  import type { updatesPage } from "../../server/updates.ts";
  import { useNotifications } from "../../notifications/centerContext.ts";
  import NoIndexHead from "../NoIndexHead.svelte";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";
  let { data }: { data: Awaited<ReturnType<typeof updatesPage>> } = $props();
  const notifications = useNotifications();
  const result = $derived(data.result.data);
  const detail = $derived(result && "body" in result ? result : null);
  let readError = $state(false);
  let revision = $state(0);
  let loading = $state(false);
  async function retry() {
    loading = true;
    try {
      await refreshAll();
    } finally {
      loading = false;
    }
  }
  $effect(() => {
    const center = notifications?.center;
    const id = detail?.id;
    void revision;
    readError = false;
    if (!center || !id) return;
    let active = true;
    void center.readAnnouncement(id).catch(() => {
      if (active) readError = true;
    });
    return () => {
      active = false;
    };
  });
</script>

<NoIndexHead />
<main
  class="mx-auto w-full max-w-[1148px] px-6 [@media(max-width:650px)]:px-5 py-8 space-y-5 wrap-anywhere"
>
  {#if !data.id}
    <h1 class="text-2xl font-bold">お知らせ</h1>
    <p class="text-sm text-muted">改善や新機能、大会などのお知らせをお届けします。</p>
  {/if}
  {#if loading}<p role="status">お知らせを読み込んでいます…</p>{/if}
  {#if !result}
    <div class="space-y-3">
      <p role="alert">
        {data.result.status === 404
          ? "お知らせが見つかりません。"
          : "お知らせを取得できませんでした。"}
      </p>
      {#if data.result.status !== 404}<Button onclick={retry} pending={loading} disabled={loading}>
          再試行
        </Button>{/if}
    </div>
  {:else if "announcements" in result}
    {#each result.announcements as entry (entry.id)}
      <Card class="gap-3" wrapContent={false}>
        <p class="text-xs text-muted">
          <time datetime={entry.date}>{entry.date}</time> ／ {data.labels[entry.kind]}
        </p>
        <h2 class="text-lg font-bold">
          <a class="text-brand underline" href="/updates/{entry.id}">{entry.title}</a>
        </h2>
        <p class="text-sm leading-relaxed">{entry.summary}</p>
        <a
          class="inline-flex min-h-11 items-center text-sm text-brand underline"
          href="/updates/{entry.id}"
        >
          全文を読む<span class="sr-only">：{entry.title}</span>
        </a>
      </Card>
    {:else}<p>お知らせはまだありません。</p>{/each}
    {#if result.nextCursor}<Button href="/updates?cursor={encodeURIComponent(result.nextCursor)}">
        もっと見る
      </Button>{/if}
  {:else}
    <article class="space-y-4">
      <p class="text-xs text-muted">
        <time datetime={result.date}>{result.date}</time> ／ {data.labels[result.kind]}
      </p>
      <h1 class="text-2xl font-bold">{result.title}</h1>
      <p class="whitespace-pre-wrap text-sm leading-relaxed">{result.body}</p>
    </article>
  {/if}
  {#if data.id}
    {#if readError}<p role="alert">
        既読を保存できませんでした。<Button appearance="quiet" onclick={() => revision++}>
          再試行
        </Button>
      </p>{/if}
    <Button href="/updates">お知らせ一覧へ</Button>
  {:else if data.cursor}
    <a class="inline-flex min-h-11 items-center text-brand underline" href="/updates">
      最新のお知らせへ
    </a>
  {/if}
  <p class="flex flex-wrap gap-5 text-sm">
    <a href="/feedback" class="text-brand underline">不具合・ご意見</a><a
      href="/"
      class="text-brand underline"
    >
      ロビーへ戻る
    </a>
  </p>
</main>
