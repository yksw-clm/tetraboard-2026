<script lang="ts">
  import { onDestroy } from "svelte";
  import {
    ownProfileHeaderSchema,
    profileHeaderAccountPath,
    profileHeaderOperationId,
    profileHeaderSourceLimit,
    type OwnProfileHeader,
    type ProfileHeaderOperation,
  } from "@tetraboard/protocol/profile-header";
  import { checkingSession, loadSession, session } from "../../client/session.svelte.ts";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";

  let {
    src,
    viewer,
    disabled,
    onBusyChange,
    onChange,
  }: {
    src?: string;
    viewer: string;
    disabled: boolean;
    onBusyChange: (busy: boolean) => void;
    onChange?: () => void;
  } = $props();

  const path = "/api" + profileHeaderAccountPath;
  const requestTimeout = 15_000;
  const types = ["image/jpeg", "image/png", "image/webp"];
  const actionClass =
    "size-11 min-h-11! rounded-full! border-0! bg-black/50! p-0! text-white! enabled:hover:bg-black/65! enabled:hover:text-white!";
  type Draft = { image: Blob; src: string } | "remove";
  let view = $state.raw<OwnProfileHeader>();
  let checked = $state(false);
  let readFailed = $state(false);
  let refresh = $state(0);
  let draft = $state.raw<Draft>();
  let processing = $state(false);
  let saving = $state(false);
  let error = $state<string>();
  let success = $state<string>();
  let failedImage = $state<string>();
  let input: HTMLInputElement;
  let settings = $state<HTMLFieldSetElement>();
  let picker: HTMLElement | undefined;
  let focusOrigin = $state.raw<HTMLElement>();
  let attempt: ProfileHeaderOperation | undefined;
  let write: AbortController | undefined;
  let rechecked = false;
  let conversion = 0;
  let serverTime: { ms: number; capturedAt: number } | undefined;
  const retaining = $derived(checkingSession());
  const ready = $derived(
    !retaining && session.current.status === "signed-in" && session.current.user.viewerRef === viewer,
  );
  const busy = $derived(disabled || processing || saving || !ready);
  const actionsBusy = $derived(busy || !checked);
  const draftSrc = $derived(draft && draft !== "remove" ? draft.src : undefined);
  const preview = $derived(view?.canReplace && draft !== "remove" ? (draftSrc ?? src) : undefined);
  const showRemove = $derived(
    draft !== "remove" && (view?.hasImage || (view?.canReplace && !!draftSrc)),
  );
  const saveDisabled = $derived(actionsBusy || (draft !== "remove" && !view?.canReplace));
  $effect(() => onBusyChange(processing || saving));

  function update(next: OwnProfileHeader, response: Response) {
    const ms = Date.parse(response.headers.get("Date") ?? "");
    if (Number.isFinite(ms)) serverTime = { ms, capturedAt: performance.now() };
    rechecked = false;
    view = next;
    readFailed = false;
    if (!next.canReplace) picker = undefined;
  }

  function sessionChanged() {
    view = undefined;
    conversion++;
    processing = false;
    picker = undefined;
    selectDraft();
    if (rechecked) return;
    rechecked = true;
    void loadSession(fetch, true);
  }

  $effect(() => {
    void refresh;
    checked = false;
    if (!ready) return;
    const controller = new AbortController();
    const { signal } = controller;
    function failed() {
      view = undefined;
      checked = true;
      readFailed = true;
    }
    const timer = setTimeout(() => {
      controller.abort();
      if (ready) failed();
    }, requestTimeout);
    void (async () => {
      try {
        const response = await fetch(path, { credentials: "same-origin", cache: "no-store", signal });
        if (signal.aborted || !ready) return;
        if (response.status === 404) {
          view = undefined;
          readFailed = false;
          return;
        }
        if (response.status === 401) return sessionChanged();
        if (!response.ok) throw new Error();
        const next = ownProfileHeaderSchema.parse(await response.json());
        if (signal.aborted || !ready) return;
        if (next.viewerRef !== viewer) return sessionChanged();
        update(next, response);
      } catch {
        if (!signal.aborted && ready) failed();
      } finally {
        if (!signal.aborted) checked = true;
        clearTimeout(timer);
      }
    })();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  });

  function canRestore(origin: HTMLElement) {
    const active = document.activeElement;
    return (
      active === origin || active === document.body || active === input.closest(".modal__dialog")
    );
  }
  $effect(() => {
    const origin = focusOrigin;
    if (!origin || actionsBusy) return;
    focusOrigin = undefined;
    if (!canRestore(origin)) return;
    const next =
      origin.isConnected && !origin.matches(":disabled")
        ? origin
        : settings?.querySelector<HTMLButtonElement>(
            draft === "remove" ? ".cancel-change" : ".choose-image, .remove-image",
          );
    (next ?? settings)?.focus({ preventScroll: true });
  });

  function selectDraft(next?: Draft) {
    if (draft && draft !== "remove") URL.revokeObjectURL(draft.src);
    draft = next;
    attempt = undefined;
    error = success = undefined;
  }
  onDestroy(() => {
    conversion++;
    write?.abort();
    write = undefined;
    if (draft && draft !== "remove") URL.revokeObjectURL(draft.src);
    onBusyChange(false);
  });

  async function prepare(file?: File) {
    const origin = picker;
    picker = undefined;
    if (!file || disabled || write || !view?.canReplace || (!origin && actionsBusy)) return;
    success = undefined;
    if (!types.includes(file.type) || !file.size || file.size > profileHeaderSourceLimit) {
      error = "5 MiB以下のJPEG・PNG・WebP画像を選んでください。";
      return;
    }
    const selected = ++conversion;
    if (origin && canRestore(origin)) focusOrigin = origin;
    error = undefined;
    processing = true;
    try {
      const { convertProfileHeader } = await import("../../client/convertProfileHeader.ts");
      const image = await convertProfileHeader(file);
      if (selected === conversion) selectDraft({ image, src: URL.createObjectURL(image) });
    } catch {
      if (selected === conversion) error = "画像を変換できませんでした。別の画像をお試しください。";
    } finally {
      if (selected === conversion) processing = false;
    }
  }

  async function save(event: MouseEvent) {
    if (!draft || !view || saveDisabled || write) return;
    const removing = draft === "remove";
    attempt ??= {
      action: removing ? "remove" : "replace",
      operationId: profileHeaderOperationId(
        serverTime ? serverTime.ms + (performance.now() - serverTime.capturedAt) : Date.now(),
      ),
      version: view.version,
      viewerRef: viewer,
    };
    const body = new FormData();
    body.set("operation", JSON.stringify(attempt));
    if (draft !== "remove") body.set("image", draft.image, "header.webp");
    const controller = new AbortController();
    write = controller;
    focusOrigin = event.currentTarget as HTMLElement;
    const current = () => write === controller && ready;
    const failure = "ヘッダー画像を保存できませんでした。もう一度お試しください。";
    saving = true;
    error = success = undefined;
    function finish() {
      if (write === controller) {
        write = undefined;
        saving = false;
      }
    }
    const timer = setTimeout(() => {
      if (current()) error = failure;
      controller.abort();
      finish();
    }, requestTimeout);
    controller.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    try {
      const response = await fetch(path, {
        method: "POST",
        body,
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!current()) return;
      if (response.status === 409 || response.status === 401) {
        const result = (await response.json().catch(() => null)) as { code?: string } | null;
        if (!current()) return;
        if (response.status === 401 || result?.code === "session_changed") return sessionChanged();
        view = undefined;
        attempt = undefined;
        error = "設定が更新されました。現在の設定を確認してから保存してください。";
        onChange?.();
        refresh++;
        return;
      }
      if (response.status === 403) {
        error = failure;
        view = undefined;
        refresh++;
        return;
      }
      if (!response.ok) throw new Error();
      const next = ownProfileHeaderSchema.parse(await response.json());
      if (!current()) return;
      if (next.viewerRef !== viewer) return sessionChanged();
      update(next, response);
      selectDraft();
      success = removing ? "ヘッダー画像を削除しました。" : "ヘッダー画像を保存しました。";
      onChange?.();
    } catch {
      if (current()) error = failure;
    } finally {
      clearTimeout(timer);
      finish();
    }
  }
</script>

<input
  bind:this={input}
  type="file"
  hidden
  accept={types.join(",")}
  oncancel={() => (picker = undefined)}
  onchange={() => {
    void prepare(input.files?.[0]);
    input.value = "";
  }}
/>
{#if (ready || retaining) && (view || readFailed || draft || error || success)}
  <fieldset
    bind:this={settings}
    tabindex="-1"
    class="mb-6 flex min-w-0 flex-col gap-3 rounded-lg border border-line p-3"
  >
    <legend class="px-1 font-semibold">
      ヘッダー画像<span
        class="ml-2 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900"
      >Premium</span>
    </legend>
    {#if view}
      {#if view.canReplace || showRemove}
        <div class="relative aspect-[4/1] w-full rounded-lg bg-surface-muted">
          {#if preview && preview !== failedImage}
            <img
              src={preview}
              class="aspect-[4/1] w-full rounded-lg h-auto object-cover"
              width="1200"
              height="300"
              alt="ヘッダー画像のプレビュー"
              onerror={() => (failedImage = preview)}
              draggable="false"
            />
          {/if}
          <div class="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2">
            {#if view.canReplace}
              <Button
                appearance="quiet"
                label={view.hasImage || draftSrc
                  ? "別の画像を選ぶ"
                  : "ヘッダー画像を選ぶ"}
                class={"choose-image " + actionClass}
                disabled={actionsBusy}
                onclick={(event) => {
                  if (!ready) return;
                  focusOrigin = undefined;
                  picker = event.currentTarget as HTMLElement;
                  input.click();
                }}
              >
                <Icon name="camera" class="size-6" />
              </Button>
            {/if}
            {#if showRemove}
              <Button
                appearance="quiet"
                label={view.hasImage ? "ヘッダー画像を削除" : "プレビュー画像を取り消す"}
                class={"remove-image " + actionClass + (view.canReplace ? " absolute! left-full ml-2" : "")}
                disabled={actionsBusy}
                onclick={(event) => {
                  focusOrigin = event.currentTarget as HTMLElement;
                  selectDraft(view?.hasImage ? "remove" : undefined);
                }}
              >
                <Icon name="close" class="size-6" />
              </Button>
            {/if}
          </div>
        </div>
      {/if}
      {#if view.canReplace}
        <p class="text-sm text-muted">JPEG・PNG・WebP（5 MiB以下）</p>
      {/if}
      {#if draft === "remove"}<p class="text-sm">保存するとヘッダー画像を削除します。</p>{/if}
      {#if !view.canReplace}
        {#if view.hasImage}
          <p class="text-sm">保存済みの画像は非公開です。ここから削除できます。</p>
        {:else}
          <p class="text-sm">画像を設定できるのはサポーターの資格がある間です。</p>
        {/if}
      {/if}
      {#if draft}
        <div class="flex flex-wrap gap-2">
          <Button
            size="compact"
            appearance="quiet"
            class="cancel-change"
            disabled={actionsBusy}
            onclick={(event) => {
              focusOrigin = event.currentTarget as HTMLElement;
              selectDraft();
            }}
          >
            画像の変更を取り消す
          </Button>
          <Button size="compact" pending={saving} disabled={saveDisabled} onclick={save}>
            ヘッダー画像を保存
          </Button>
        </div>
      {/if}
    {/if}
    {#if processing}<p role="status" class="text-sm">ヘッダー画像を変換しています…</p>{/if}
    {#if readFailed}
      <div class="flex flex-wrap items-center gap-2">
        <p role="alert" class="text-sm text-danger">ヘッダー画像の設定を取得できませんでした。</p>
        <Button size="compact" appearance="quiet" disabled={busy} onclick={() => refresh++}>再試行</Button>
      </div>
    {/if}
    {#if error}<p role="alert" class="text-sm">{error}</p>{/if}
    {#if success}<p role="status" class="text-sm">{success}</p>{/if}
  </fieldset>
{/if}
