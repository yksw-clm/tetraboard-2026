<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import Modal from "../components/ui/Modal.svelte";
  import Button from "../components/ui/Button.svelte";
  import Icon from "../components/ui/Icon.svelte";
  import BadgeDetails from "./BadgeDetails.svelte";
  import type { NotificationCenter } from "./notificationCenter.ts";
  import type { DisplayNotification, DisplayNotificationList } from "./notificationResponses.ts";
  import { NotificationRequestError } from "./notificationRequest.ts";
  let {
    center,
    onclose,
    storageError,
  }: { center: NotificationCenter; onclose: () => void; storageError: boolean } = $props();
  const cached = untrack(() => center.cache.getSnapshot());
  let rows = $state.raw(cached?.notifications ?? []);
  let cursor = $state(cached?.nextCursor ?? null);
  let upperBound = $state(cached?.upperBound ?? 0);
  let loaded = $state(!!cached);
  let pending = $state(false);
  let source = $state("refresh");
  let error = $state("");
  let selected = $state.raw<DisplayNotification>();
  let removed = $state(false);
  let unavailable = $state(false);
  let body = $state<HTMLDivElement>();
  let scrollTop = 0;
  let version = 0;
  function firstCoveredId(page: DisplayNotificationList) {
    return page.nextCursor === null ? 0 : (page.notifications.at(-1)?.id ?? Infinity);
  }
  onMount(() => {
    const unsubscribe = center.cache.subscribeLatest((page) => {
      const lower = firstCoveredId(page);
      const ids = new Set(page.notifications.map((n) => n.id));
      const visible = (n: DisplayNotification) => n.id < lower || ids.has(n.id);
      rows = rows.filter(visible);
      if (selected && !visible(selected)) {
        selected = undefined;
        removed = true;
        error = "";
        void tick().then(() => body?.querySelector("button")?.focus());
      }
    });
    void load(undefined, true);
    void center.refresh();
    return () => {
      version++;
      unsubscribe();
    };
  });
  async function load(next?: string, background = false) {
    const request = ++version;
    source = next ? "more" : "refresh";
    pending = !background || !loaded;
    error = "";
    try {
      const page = await center.list(next);
      if (version !== request) return;
      if (next)
        rows = [
          ...rows,
          ...page.notifications.filter((n) => !rows.some((row) => row.id === n.id)),
        ].sort((a, b) => b.id - a.id);
      else {
        rows = [...page.notifications, ...rows.filter((n) => n.id < firstCoveredId(page))];
        removed = false;
      }
      cursor = page.nextCursor;
      upperBound = page.upperBound;
      loaded = true;
    } catch {
      if (version === request) error = "お知らせを取得できませんでした。";
    } finally {
      if (version === request) pending = false;
    }
  }
  async function allRead() {
    const request = ++version;
    source = "read-all";
    pending = true;
    error = "";
    try {
      await center.readAll(upperBound);
      rows = rows.map((n) => ({ ...n, read: n.id <= upperBound || n.read }));
    } catch {
      error = "既読を保存できませんでした。再試行してください。";
    } finally {
      if (version === request) pending = false;
    }
  }
  async function select(n: DisplayNotification) {
    const request = ++version;
    if (!selected) scrollTop = body?.scrollTop ?? 0;
    selected = n;
    error = "";
    unavailable = false;
    if (body) body.scrollTop = 0;
    try {
      await center.read(n);
      rows = rows.map((row) => (row.id === n.id ? { ...row, read: true } : row));
    } catch (e) {
      if (request !== version || !selected) return;
      if (e instanceof NotificationRequestError && e.status === 404) {
        unavailable = true;
        rows = rows.filter((row) => row.id !== n.id);
      } else error = "既読を保存できませんでした。";
    }
  }
  async function back() {
    const id = selected?.id;
    selected = undefined;
    error = "";
    await tick();
    body
      ?.querySelector<HTMLButtonElement>(`[data-notification-id="${id}"]`)
      ?.focus({ preventScroll: true });
    if (body) body.scrollTop = scrollTop;
  }
</script>

{#snippet backButton()}
  <Button
    appearance="secondary"
    label="一覧に戻る"
    class="size-9 min-h-9! min-w-9 p-0!"
    onclick={back}
  >
    <Icon name="arrow" class="size-4 rotate-180" />
  </Button>
{/snippet}
<Modal
  open
  title="お知らせ"
  scrollBody
  bind:body
  {onclose}
  footer={selected ? backButton : undefined}
>
  {#if storageError}<p role="status" class="mb-3 text-sm">
      既読はこの画面で反映されていますが、再読み込み後は保持されない場合があります。
    </p>{/if}
  {#if selected}
    {@const n = selected}
    {#if unavailable}<p role="alert" class="text-sm">
        このお知らせは現在表示できません。一覧を更新してください。
      </p>
    {:else}
      <article class="space-y-4 wrap-anywhere">
        <h2 class="text-lg font-bold">{n.presentation.title}</h2>
        {#if n.presentation.subtitle}<p class="text-sm">{n.presentation.subtitle}</p>{/if}
        {#if n.presentation.body !== undefined}<p
            class={n.kind === "tournament"
              ? "text-sm"
              : "whitespace-pre-wrap text-sm leading-relaxed"}
          >
            {n.presentation.body}
          </p>{/if}
        {#if n.kind === "badge"}<BadgeDetails award={n.badge} />{/if}
        {#if error}<div role="alert" class="space-y-2 text-sm">
            <p>{error}</p>
            <Button appearance="secondary" size="compact" onclick={() => select(n)}>
              既読を再試行
            </Button>
          </div>{/if}
        <a
          data-sveltekit-reload
          class="inline-flex min-h-11 items-center text-sm text-brand underline"
          href={n.presentation.path}
          onclick={onclose}
        >
          {n.presentation.linkLabel}
        </a>
      </article>
    {/if}
  {:else}
    <div class="mb-3 flex flex-wrap gap-2">
      <Button
        appearance="secondary"
        size="compact"
        label="お知らせを更新"
        class="size-9 min-h-9! min-w-9 p-0!"
        disabled={pending}
        pending={pending && source === "refresh"}
        onclick={() => load()}
      >
        <Icon name="refresh" class="size-4" />
      </Button>
      <Button
        appearance="secondary"
        size="compact"
        class="min-h-9! px-3! py-1.5!"
        disabled={pending || !loaded}
        pending={pending && source === "read-all"}
        onclick={allRead}
      >
        すべて既読にする
      </Button>
    </div>
    {#if removed}<p role="status" class="mb-3 text-sm">
        このお知らせは表示できなくなりました。
      </p>{/if}
    {#if pending && !loaded}<p role="status">お知らせを読み込んでいます…</p>{/if}
    {#if error}<div role="alert" class="mb-3 text-sm">
        <p>{error}</p>
        <Button
          appearance="secondary"
          size="compact"
          disabled={pending}
          onclick={() =>
            source === "read-all"
              ? allRead()
              : load(source === "more" && cursor ? cursor : undefined)}
        >
          再試行
        </Button>
      </div>{/if}
    {#if loaded && !rows.length}<p class="text-sm">お知らせはありません。</p>{/if}
    <div class="divide-y divide-line">
      {#each rows as n (n.id)}
        <button
          data-notification-id={n.id}
          type="button"
          disabled={pending}
          onclick={() => select(n)}
          class="flex w-full flex-col gap-2 border-0 bg-transparent px-1 py-4 text-left text-ink hover:bg-surface-muted focus-visible:outline-[3px] focus-visible:outline-focus disabled:cursor-wait"
        >
          <span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <span>{n.presentation.label}</span>
            <time datetime={new Date(n.createdAtMs).toISOString()}>
              {new Date(n.createdAtMs).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}
            </time>
            {#if !n.read}<span class="text-danger font-bold">未読</span>{/if}
          </span><span class="text-sm font-bold wrap-anywhere">{n.presentation.title}</span>
        </button>
      {/each}
    </div>
    {#if cursor}<Button
        appearance="secondary"
        size="compact"
        pending={pending && source === "more"}
        disabled={pending}
        onclick={() => load(cursor ?? undefined)}
      >
        もっと見る
      </Button>{/if}
  {/if}
</Modal>
