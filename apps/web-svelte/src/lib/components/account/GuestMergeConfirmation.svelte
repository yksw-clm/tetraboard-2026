<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import type { SessionUser } from "#lib/client/session.ts";
  import { latestSessionCheck } from "#lib/client/session.svelte.ts";
  import {
    afterGuestMerge,
    consumeSupporterSetupReturn,
    guestMergeRequest,
    type PendingMerge,
  } from "#lib/client/guestMerge.ts";
  import { clearGuestRegistration, readGuestRegistration } from "#lib/client/guestRegistration.ts";
  import {
    clearRegistrationReturn,
    readRegistrationReturn,
  } from "#lib/client/registrationReturn.ts";
  import Button from "../ui/Button.svelte";
  import Modal from "../ui/Modal.svelte";

  let { user }: { user: SessionUser } = $props();
  const identity = $derived(user.profileId ?? user.username);
  let pending = $state.raw<PendingMerge & { signal: AbortSignal; path: string }>();
  let busy = $state(false);
  let message = $state<string>();
  let loadError = $state(false);
  let revision = $state(0);

  $effect(() => {
    void revision;
    pending = undefined;
    loadError = false;
    message = undefined;
    busy = false;
    if (!identity) return;
    const controller = new AbortController();
    const { signal } = controller;
    const path = afterGuestMerge(page.url.pathname, page.url.search);
    void guestMergeRequest("GET", signal).then(
      (value) => {
        if (signal.aborted) return;
        if (value) pending = { ...value, signal, path };
        // 統合成功の応答を受け取れなかった場合も、確定済みの手続きを再開します。
        else if (readGuestRegistration()?.linkGuest) void goto(path, { replace: true });
      },
      () => {
        if (!signal.aborted) loadError = true;
      },
    );
    return () => controller.abort();
  });

  async function respond(merge: boolean) {
    if (busy || !pending) return;
    busy = true;
    message = undefined;
    const { signal, path, roomRegistrationId } = pending;
    try {
      const check = latestSessionCheck();
      if (check?.pending && !(await check.promise)) return;
      // 本人やページが変わった後に、前の人の選択を送信・反映しません。
      if (signal.aborted) return;
      await guestMergeRequest(merge ? "POST" : "DELETE", signal);
      if (signal.aborted) return;
      const supporterSetupDeclined =
        !merge && consumeSupporterSetupReturn() && readRegistrationReturn()?.path === "/supporter";
      if (supporterSetupDeclined) clearRegistrationReturn();
      const handoff = readGuestRegistration();
      const cancelled =
        !merge && handoff?.linkGuest && handoff.registrationId === roomRegistrationId;
      pending = undefined;
      if (cancelled) {
        clearGuestRegistration(handoff);
        clearRegistrationReturn();
      }
      if (cancelled || merge) window.location.replace(path);
      else
        await goto(path, {
          replace: true,
          state: supporterSetupDeclined ? { supporterSetupDeclined } : undefined,
        });
    } catch (error) {
      if (!signal.aborted)
        message = error instanceof Error ? error.message : "引き継ぎできませんでした。";
    } finally {
      if (!signal.aborted) busy = false;
    }
  }
</script>

{#if loadError}
  <div class="app-theme p-3 text-sm">
    <p role="alert">ゲスト記録の引き継ぎ状態を確認できません。再試行してください。</p>
    <Button size="compact" onclick={() => revision++}>再試行</Button>
  </div>
{:else if pending}
  <Modal open title="ゲストの記録を引き継ぐ" {busy} onrequestclose={() => void respond(false)}>
    <p class="text-sm">
      {pending.isNewTarget
        ? `ゲスト「${pending.guestName}」の名前と全記録を保って連携を完了します。参加中のルームを退室し、大会の待機を取り消してから進んでください。`
        : `ゲスト「${pending.guestName}」の全ゲームの棋譜・戦績・バッジ・大会成績と公開チャットの投稿・通報を「${user.name}」へ引き継ぎますか？プロフィールはログイン先の設定を使い、公開チャットの投稿停止・送信制限も引き継ぎます。引き継がずにログインすると、元ゲストの記録には戻れなくなります。記録は自動削除されません。`}
    </p>
    {#if pending.isNewTarget}
      <p class="mt-2 text-sm">
        連携をやめてログインすると、元ゲストの記録には戻れなくなります。記録は自動削除されません。
      </p>
    {/if}
    {#if message}<p role="alert">{message}</p>{/if}
    <div class="mt-4 flex gap-3">
      <Button onclick={() => void respond(true)} pending={busy} disabled={busy}>
        {pending.isNewTarget ? "連携を完了" : "引き継ぐ"}
      </Button>
      <Button appearance="secondary" onclick={() => void respond(false)} disabled={busy}>
        {pending.isNewTarget ? "連携をやめてログインする" : "引き継がずにログインする"}
      </Button>
    </div>
  </Modal>
{/if}
