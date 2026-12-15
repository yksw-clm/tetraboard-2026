<script lang="ts">
  import { untrack, tick } from "svelte";
  import { chatCharacterLimit, countCharacters } from "@tetraboard/protocol";
  import {
    lobbyOperationResultSchema,
    lobbyPostResultSchema,
    tournamentChatSchema,
  } from "@tetraboard/protocol/general-lobby";
  import { createUuid } from "#lib/client/createUuid.ts";
  import { entryProfile } from "#lib/client/entrySession.ts";
  import { session } from "#lib/client/session.svelte.ts";
  import { sessionReady } from "./participation.svelte.ts";
  import { lobbyRequest } from "../lobby/lobbyRequest.ts";
  import { poll } from "./poll.ts";
  import PlayerAvatar from "../players/PlayerAvatar.svelte";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";
  import Modal from "../ui/Modal.svelte";
  import Icon from "../ui/Icon.svelte";
  let {
    id,
    available,
    disabled,
    enter,
  }: { id: number; available: boolean; disabled: boolean; enter: () => void } = $props();
  const path = untrack(() => "/tournaments/" + id + "/chat");
  const draftKey = untrack(() => "tetraboard:tournament-chat:" + id + ":draft");
  const hiddenKey = "tetraboard:lobby-chat:hidden";
  const titleId = $derived("tournament-" + id + "-chat-title");
  function draft() {
    try {
      return sessionStorage.getItem(draftKey) ?? "";
    } catch {
      return "";
    }
  }
  function readHidden(): string[] {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(hiddenKey) ?? "[]");
      return Array.isArray(value) && value.every((v) => typeof v === "string") ? value : [];
    } catch {
      return [];
    }
  }
  let hidden = $state(readHidden());
  function toggle(sender: string) {
    hidden = hidden.includes(sender) ? hidden.filter((s) => s !== sender) : [...hidden, sender];
    try {
      localStorage.setItem(hiddenKey, JSON.stringify(hidden));
    } catch {
      /* 保存できなくてもこの画面では非表示を続けます。 */
    }
  }
  let input = $state(draft());
  $effect(() => {
    try {
      sessionStorage.setItem(draftKey, input);
    } catch {
      /* 保存できなくても入力を保持します。 */
    }
  });
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
  const identity = $derived(user?.profileId ?? user?.username);
  let page = $state.raw<ReturnType<typeof tournamentChatSchema.parse>>();
  let error = $state<string>();
  let notice = $state<string>();
  let loading = $state(true);
  let sending = $state(false);
  let reporting = $state(false);
  let expanded = $state<string>();
  let reportId = $state<string>();
  let newCount = $state(0);
  let now = $state(Date.now());
  let received = $state(0);
  let log: HTMLUListElement;
  let follow = true,
    composing = false;
  let anchors: { id: string; offset: number }[] = [];
  let request: AbortController | undefined;
  let limit = 50,
    generation = 0;
  let retry: { requestId: string; text: string } | undefined;
  const serverNow = $derived((page?.serverTimeMs ?? 0) + now - received);
  const closed = $derived(page?.closesAtMs != null && serverNow >= page.closesAtMs);
  const count = $derived(countCharacters(input.trim()));
  const stopped = $derived(page && (!page.acceptingPosts || page.postingStopped));
  const blocked = $derived(
    !page ||
      sending ||
      loading ||
      session.current.status === "loading" ||
      session.current.status === "error" ||
      stopped ||
      closed ||
      page.availableAtMs > serverNow ||
      !count ||
      count > chatCharacterLimit,
  );
  function scroll() {
    anchors = [...log.querySelectorAll<HTMLElement>("[data-message-id]")]
      .filter((row) => row.offsetTop + row.offsetHeight >= log.scrollTop)
      .slice(0, 10)
      .map((row) => ({ id: row.dataset.messageId!, offset: row.offsetTop - log.scrollTop }));
    follow = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  }
  function latest() {
    follow = true;
    newCount = 0;
    if (log) log.scrollTop = log.scrollHeight;
  }
  function abort() {
    request?.abort();
    request = undefined;
  }
  async function refresh(more = false) {
    if (request) return;
    const controller = new AbortController();
    request = controller;
    const { signal } = controller;
    try {
      let size = more ? Math.min(500, limit + 50) : limit;
      const read = () => lobbyRequest(path + "?limit=" + size, tournamentChatSchema, signal);
      const known = new Set(page?.messages.map((m) => m.id));
      let next = await read();
      const additions = next.messages.filter((m) => !known.has(m.id)).length;
      // 新着があっても読んでいた行を履歴から押し出さないようにします。
      if (known.size && additions && !more && size < 500 && !signal.aborted) {
        size = Math.min(500, size + additions);
        next = await read();
      }
      if (signal.aborted) return;
      limit = size;
      page = next;
      received = now = Date.now();
      loading = false;
      error = undefined;
      await tick();
      if (signal.aborted) return;
      if (follow) latest();
      else {
        for (const anchor of anchors) {
          const row = log.querySelector<HTMLElement>('[data-message-id="' + anchor.id + '"]');
          if (row) {
            log.scrollTop = row.offsetTop - anchor.offset;
            break;
          }
        }
        newCount += next.messages.filter((m) => !known.has(m.id)).length;
      }
    } catch (e) {
      if (!signal.aborted) {
        loading = false;
        error = e instanceof Error ? e.message : "チャットを取得できませんでした。";
      }
    } finally {
      if (request === controller) request = undefined;
    }
  }
  $effect(() => {
    void identity;
    limit = 50;
    retry = undefined;
    page = undefined;
    error = undefined;
    loading = true;
    sending = reporting = false;
    reportId = expanded = undefined;
    const stop = poll(() => void refresh(), 5000, abort);
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => {
      generation++;
      stop();
      abort();
      clearInterval(timer);
    };
  });
  async function more() {
    follow = false;
    const height = log.scrollHeight;
    await refresh(true);
    requestAnimationFrame(() => {
      if (log) log.scrollTop += log.scrollHeight - height;
    });
  }
  async function send(event: SubmitEvent) {
    event.preventDefault();
    if (blocked || composing) return;
    const current = generation;
    const text = input.trim();
    sending = true;
    error = undefined;
    if (retry?.text !== text) retry = { requestId: createUuid(), text };
    try {
      if (!(await sessionReady()) || generation !== current) return;
      const result = await lobbyRequest(path, lobbyPostResultSchema, undefined, retry);
      if (current !== generation || !page) return;
      retry = undefined;
      page = { ...page, availableAtMs: result.availableAtMs };
      await refresh();
      if (current !== generation) return;
      if (input.trim() === text) input = "";
      latest();
    } catch (e) {
      if (current === generation) error = e instanceof Error ? e.message : "投稿できませんでした。";
    } finally {
      if (current === generation) sending = false;
    }
  }
  async function report() {
    if (reporting || !reportId) return;
    const current = generation;
    reporting = true;
    try {
      if (!(await sessionReady()) || current !== generation) return;
      await lobbyRequest(path + "/reports", lobbyOperationResultSchema, undefined, {
        messageId: reportId,
      });
      if (current !== generation) return;
      notice = "通報を受け付けました。";
      reportId = undefined;
    } catch (e) {
      if (current === generation) error = e instanceof Error ? e.message : "通報できませんでした。";
    } finally {
      if (current === generation) reporting = false;
    }
  }
  const date = new Intl.DateTimeFormat("ja", { month: "long", day: "numeric" });
  const time = new Intl.DateTimeFormat("ja", { hour: "2-digit", minute: "2-digit" });
</script>

<section aria-labelledby={titleId} class="min-w-0">
  <Card wrapContent={false} class="h-[480px] min-h-0 gap-3 p-4! md:h-[560px]">
    <div><h2 id={titleId} class="text-lg font-bold">大会チャット</h2></div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (キーボードでも履歴をスクロールできます) -->
    <ul
      bind:this={log}
      onscroll={scroll}
      aria-label="大会チャット履歴"
      tabindex="0"
      class="m-0 min-h-0 flex-1 list-none overflow-y-auto overscroll-contain rounded-panel border border-solid border-line p-2.5 [scrollbar-width:thin]"
    >
      {#if loading}<li role="status" class="text-xs text-muted">
          チャットを読み込んでいます…
        </li>{/if}
      {#if page?.nextCursor}<li>
          <Button size="compact" appearance="quiet" disabled={loading} onclick={more}>
            以前の発言を見る
          </Button>
        </li>{/if}
      {#if !page?.messages.length && !loading}<li class="pt-10 text-center text-xs text-muted">
          まだメッセージはありません。<br />挨拶や大会の感想を、気軽に書いてみませんか？
        </li>{/if}
      {#each page?.messages ?? [] as m, i (m.id)}
        {@const muted = hidden.includes(m.senderId)}
        <li data-message-id={m.id} class="border-b border-solid border-line py-1 last:border-0">
          {#if !i || new Date(page!.messages[i - 1]!.sentAtMs).toDateString() !== new Date(m.sentAtMs).toDateString()}<p
              class="py-2 text-center text-[11px] text-muted"
            >
              {date.format(m.sentAtMs)}
            </p>{/if}
          <div
            class={[
              "grid grid-cols-[20px_minmax(0,1fr)_34px_20px] items-start gap-1.5 rounded-control px-2 py-1.5",
              m.own && "bg-[#e9f4ec]",
            ]}
          >
            <PlayerAvatar
              appearance={{ kind: "human", avatarUrl: m.avatarUrl }}
              target={{ source: "chat", messageId: m.id, tournamentId: id }}
              label={m.senderName + "のアイコン"}
              class="size-5 [&_svg]:size-3"
            />
            <p class="min-w-0 flex-1 text-xs leading-5 wrap-anywhere">
              <strong class="mr-1.5 font-semibold text-ink-secondary">{m.senderName}</strong><span
                class={["whitespace-pre-wrap", muted ? "text-muted" : "text-ink"]}
              >
                {muted ? "この人の発言を非表示中" : m.text}
              </span>
            </p>
            <span
              title={new Date(m.sentAtMs).toLocaleString("ja")}
              class="whitespace-nowrap text-right text-[10px] leading-5 text-muted tabular-nums"
            >
              {time.format(m.sentAtMs)}
            </span>
            {#if !m.own}<Button
                size="compact"
                appearance="quiet"
                class="size-5! min-h-5! min-w-5 p-0! text-muted"
                label={m.senderName + "の発言の操作"}
                expanded={expanded === m.id}
                hasPopup={false}
                onclick={() => (expanded = expanded === m.id ? undefined : m.id)}
              >
                ···
              </Button>
            {:else}<span aria-hidden="true" class="size-5"></span>{/if}
          </div>
          {#if expanded === m.id}
            <div class="mt-1 ml-7 flex flex-wrap gap-1">
              <Button
                size="compact"
                appearance="quiet"
                class="min-h-7! px-1! text-[11px]!"
                onclick={() => toggle(m.senderId)}
              >
                {muted ? "発言を表示" : "この人の発言を非表示"}
              </Button>
              <Button
                size="compact"
                appearance="quiet"
                class="min-h-7! px-1! text-[11px]!"
                disabled={!user || reporting}
                onclick={() => (reportId = m.id)}
              >
                通報
              </Button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if error}<p role="alert" class="text-xs text-danger">
        {error}
        <Button size="compact" appearance="quiet" onclick={() => void refresh()}>再試行</Button>
      </p>{/if}
    {#if notice}<p role="status" class="text-xs text-brand">{notice}</p>{/if}
    {#if newCount}<Button size="compact" appearance="quiet" onclick={latest}>
        新着{newCount}件・最新へ
      </Button>{/if}
    {#if closed}<p role="status" class="text-xs text-muted">チャットの投稿受付は終了しました。</p>
    {:else}
      {#if stopped}<p role="status" class="text-xs text-muted">
          現在、大会チャットへの投稿は停止されています。
        </p>{/if}
      {#if user?.profileCompleted && entryProfile(user) && page?.entered}
        <form class="flex shrink-0 flex-col gap-2" onsubmit={send}>
          <div class="textfield flex min-w-0 flex-col gap-1">
            <div class="flex items-center justify-between gap-2">
              <label class="label text-[13px] font-[650] text-ink" for={titleId + "-input"}>
                メッセージ
              </label>
              <span
                class={["text-[11px]", count > chatCharacterLimit ? "text-danger" : "text-muted"]}
              >
                {count} / {chatCharacterLimit}
              </span>
            </div>
            <div class="grid grid-cols-[minmax(0,1fr)_auto] items-stretch gap-2">
              <input
                id={titleId + "-input"}
                bind:value={input}
                aria-invalid={count > chatCharacterLimit}
                placeholder="挨拶や大会の感想をどうぞ"
                autocomplete="off"
                oncompositionstart={() => (composing = true)}
                oncompositionend={() => (composing = false)}
                onkeydown={(e) => {
                  if (e.key === "Enter" && (composing || e.isComposing)) e.preventDefault();
                }}
                class="input input--primary min-w-0 w-full rounded-control border border-solid border-input bg-surface-input h-12 min-h-12 px-2.5 py-0 text-[13px] [@media(max-width:767px)]:text-base aria-invalid:border-danger"
              />
              <Button
                size="compact"
                type="submit"
                class="h-12! min-h-12!"
                disabled={blocked}
                pending={sending}
              >
                <Icon name="send" class="size-4" />送信
              </Button>
            </div>
          </div>
        </form>
      {:else}
        <div
          class="flex shrink-0 flex-col items-center gap-2 rounded-control bg-surface-muted px-3 py-3"
        >
          <p class="text-xs text-muted">
            {loading || session.current.status === "loading"
              ? "チャットの投稿資格を確認しています…"
              : !page
                ? "チャットの投稿資格を確認できませんでした。"
                : "投稿にはこの大会へのエントリーが必要です。"}
          </p>
          {#if available}<Button
              size="compact"
              onclick={enter}
              disabled={disabled || !page || stopped}
            >
              エントリーして投稿
            </Button>{/if}
        </div>
      {/if}
    {/if}
  </Card>
  {#if reportId}<Modal
      open
      compact
      title="メッセージを通報"
      busy={reporting}
      onclose={() => (reportId = undefined)}
    >
      <p class="mb-4 text-sm">この発言を運営に通報しますか？</p>
      <Button pending={reporting} disabled={reporting} onclick={report}>通報する</Button>
    </Modal>{/if}
</section>
