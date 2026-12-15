<script lang="ts">
  import { gameCatalog, gameIds, isGameScope } from "@tetraboard/protocol/games";
  import { countCharacters } from "@tetraboard/protocol";
  import Button from "../ui/Button.svelte";
  import type { createFeedback } from "./feedback.svelte.ts";

  let { feedback }: { feedback: ReturnType<typeof createFeedback> } = $props();
  const { draft, busy, technicalInfo } = $derived(feedback);
  const fieldClass =
    "w-full rounded-control border border-line bg-white p-3 text-sm text-ink focus-visible:outline-focus disabled:opacity-60";
</script>

{#if feedback.receipt}
  <div class="space-y-4">
    <div role="status">
      <h2 class="text-lg font-bold">ご意見を受け付けました</h2>
      <p class="mt-2">ありがとうございます。サービスの改善に役立てます。</p>
    </div>
    <p class="break-all text-sm">受付番号：{feedback.receipt}</p>
    <p class="text-sm text-muted">
      個別の返信はありません。公開した改善はお知らせでお伝えします。
    </p>
    <a href="/updates" class="text-brand underline">
      お知らせを見る
    </a>
    <div>
      <Button appearance="secondary" onclick={feedback.reset}>
        別のご意見を送る
      </Button>
    </div>
  </div>
{:else}
  <form
    class="space-y-4"
    onsubmit={(event) => {
      event.preventDefault();
      void feedback.submit();
    }}
  >
    <p class="text-sm text-muted">不具合や、もっと楽しむためのアイデアをお聞かせください。</p>
    <label class="block text-sm font-bold">
      種別（必須）
      <select
        class={`${fieldClass} mt-1`}
        value={draft.kind}
        disabled={busy}
        onchange={(e) => feedback.update("kind", e.currentTarget.value as typeof draft.kind)}
      >
        <option value="">選んでください</option>
        <option value="bug">不具合</option>
        <option value="request">機能の要望</option>
        <option value="opinion">その他のご意見</option>
      </select>
    </label>
    <label class="block text-sm font-bold">
      対象
      <select
        class={`${fieldClass} mt-1`}
        value={draft.game}
        disabled={busy}
        onchange={(e) => {
          if (isGameScope(e.currentTarget.value)) feedback.update("game", e.currentTarget.value);
        }}
      >
        <option value="all">サービス全体</option>
        {#each gameIds as id (id)}
          <option value={id}>
            {gameCatalog[id].name}
          </option>
        {/each}
      </select>
    </label>
    <label class="block text-sm font-bold">
      内容（必須）
      <textarea
        class={`${fieldClass} mt-1 min-h-28`}
        rows={4}
        value={draft.body}
        disabled={busy}
        oninput={(e) => feedback.update("body", e.currentTarget.value)}
        placeholder={
          draft.kind === "request"
            ? "欲しい機能や、今困っていることを教えてください。"
            : "起きたことや、感じたことを教えてください。"
        }
      ></textarea>
      <span class="block text-right text-xs font-normal text-muted">
        {countCharacters(draft.body.trim())}/2,000文字
      </span>
    </label>
    <label class="block text-sm font-bold">
      {draft.kind === "bug"
        ? "期待していた動作"
        : draft.kind === "request"
          ? "何ができると嬉しいですか？"
          : "期待・目的"}（任意）
      <textarea
        class={`${fieldClass} mt-1`}
        rows={2}
        value={draft.expectation}
        disabled={busy}
        oninput={(e) => feedback.update("expectation", e.currentTarget.value)}
      ></textarea>
      <span class="block text-right text-xs font-normal text-muted">
        {countCharacters(draft.expectation.trim())}/500文字
      </span>
    </label>
    {#if draft.kind === "bug"}
      <label class="block text-sm font-bold">
        再現手順（任意）
        <textarea
          class={`${fieldClass} mt-1`}
          rows={3}
          value={draft.steps}
          disabled={busy}
          oninput={(e) => feedback.update("steps", e.currentTarget.value)}
          placeholder="どの操作をすると起きますか？"
        ></textarea>
        <span class="block text-right text-xs font-normal text-muted">
          {countCharacters(draft.steps.trim())}/1,000文字
        </span>
      </label>
      <div class="rounded-control bg-surface-muted p-3 text-xs">
        <label class="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.technical}
            disabled={busy}
            onchange={(e) => feedback.update("technical", e.currentTarget.checked)}
          />
          技術情報を添付する
        </label>
        <details>
          <summary class="cursor-pointer py-2">送る技術情報を確認</summary>
          <div class="break-words space-y-1">
            <p>
              画面：{technicalInfo.page} ／ 対象：{technicalInfo.game}
            </p>
            <p>ブラウザ：{technicalInfo.browser}</p>
            <p>
              画面サイズ：{technicalInfo.width}×{technicalInfo.height}
            </p>
            <p>ビルド：{technicalInfo.build}</p>
            {#if technicalInfo.room}
              <p>
                部屋：{technicalInfo.room.id} ／ 世代：{technicalInfo.room.instanceId} ／ 局：
                {technicalInfo.room.roundId ?? "—"}
              </p>
            {/if}
            <p>URL・招待情報・参加資格・チャット・盤面は送信しません。</p>
          </div>
        </details>
      </div>
    {/if}
    <label class="block text-sm font-bold">
      スクリーンショット（任意・1枚）
      <input
        class={`${fieldClass} mt-1 file:mr-2 file:rounded file:border-0 file:px-2 file:py-1`}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={busy}
        onchange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void feedback.selectImage(file);
        }}
      />
    </label>
    {#if feedback.preview}
      <div class="space-y-2">
        <img
          src={feedback.preview}
          alt="添付するスクリーンショットのプレビュー"
          class="max-h-64 w-full object-contain rounded-control"
        />
        <Button
          appearance="quiet"
          size="compact"
          disabled={busy}
          onclick={feedback.removeImage}
        >
          画像を取り消す
        </Button>
      </div>
    {/if}
    <p class="text-xs text-muted">
      元画像は5MBまで。名前やチャットが写る場合は、隠してから添付してください。
    </p>
    <p class="text-xs text-muted">
      投稿は公開されません。個別の返信はありません。保存期間は180日です。改善内容は<a
        href="/updates"
        class="text-brand underline">お知らせ</a>で確認できます。
    </p>
    {#if feedback.message}
      <p role="alert" class="text-sm text-danger">
        {feedback.message}
      </p>
    {/if}
    <Button class="w-full" type="submit" disabled={busy} pending={feedback.submitting}>
      送信する
    </Button>
  </form>
{/if}
