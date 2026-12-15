<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import { session, signedOut } from "#lib/client/session.svelte.ts";
  import { accountRequest } from "#lib/client/accountRequest.ts";
  import {
    isXAuthorizationUrl,
    loginProviderNames,
    type SocialProvider,
  } from "#lib/client/socialProviders.ts";
  import ProfileSetupShell from "./ProfileSetupShell.svelte";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";
  const receiptKey = "tetraboard:deletion-receipt";
  type DeletionState = {
    verified: boolean;
    seated: boolean;
    changedAccount?: boolean;
    additionalProvider?: SocialProvider;
  };

  function oauthError(params: Pick<URLSearchParams, "has" | "get">) {
    if (params.has("error"))
      return "再認証が完了しませんでした。登録した方法で再度認証してください。";
    const result = params.get("providerReauth");
    if (result === "cancelled") return "追加したログイン方法の認可を中止しました。";
    if (result === "restart" || result === "unavailable")
      return "追加したログイン方法の再認可が完了しませんでした。削除画面で認証状態を確認してください。";
    return null;
  }
  function readReceipt() {
    try {
      return sessionStorage.getItem(receiptKey);
    } catch {
      return null;
    }
  }
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
  let receipt = $state(readReceipt());
  let confirmation = $state.raw<DeletionState | null>(null);
  let status = $state("processing");
  let confirmed = $state(false);
  let busy = $state(false);
  let error = $state(untrack(() => oauthError(page.url.searchParams)));
  let revision = $state(0);
  $effect(() => {
    void revision;
    const currentUser = user;
    const currentReceipt = receipt;
    let canceled = false;
    let fetching = false;
    const refresh = async () => {
      if (fetching) return;
      fetching = true;
      try {
        if (currentReceipt) {
          const result = (await accountRequest("/api/account/deletion/status", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ receipt: currentReceipt }),
          })) as { status: string };
          if (!canceled) {
            status = result.status;
            error = null;
          }
        } else if (currentUser) {
          const result = (await accountRequest(
            "/api/account/deletion/confirmation",
          )) as DeletionState;
          if (!canceled) confirmation = result;
        }
      } catch (e) {
        if (!canceled) error = e instanceof Error ? e.message : "確認できませんでした。";
      } finally {
        fetching = false;
      }
    };
    void refresh();
    const timer = receipt ? setInterval(() => void refresh(), 10000) : undefined;
    return () => {
      canceled = true;
      clearInterval(timer);
    };
  });
  async function reauth(additional = false) {
    busy = true;
    error = null;
    try {
      const path = additional
        ? "/api/account/deletion/reauth-provider"
        : "/api/account/deletion/reauth";
      const result = (await accountRequest(path, { method: "POST" })) as { url: string };
      const url = new URL(result.url);
      if (
        !["https://accounts.google.com", "https://discord.com"].includes(url.origin) &&
        !isXAuthorizationUrl(url)
      )
        throw new Error("再認証を開始できません。");
      window.location.assign(url.href);
    } catch (e) {
      error = e instanceof Error ? e.message : "再認証できません。";
      if (additional) revision++;
      busy = false;
    }
  }
  async function remove() {
    if (!confirmed) return;
    busy = true;
    error = null;
    try {
      const result = (await accountRequest("/api/account/deletion/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      })) as { receipt: string };
      receipt = result.receipt;
      try {
        sessionStorage.setItem(receiptKey, result.receipt);
      } catch {
        /* 現在の画面で状況確認を続けます。 */
      }
      signedOut();
    } catch (e) {
      error = e instanceof Error ? e.message : "削除できません。";
      confirmed = false;
      confirmation = null;
      revision++;
    } finally {
      busy = false;
    }
  }

  async function cancel() {
    busy = true;
    try {
      await accountRequest("/api/account/deletion/cancel", { method: "POST" });
      await goto("/account");
    } catch (e) {
      error = e instanceof Error ? e.message : "手続きを終了できません。";
      busy = false;
    }
  }
  function closeReceipt() {
    try {
      sessionStorage.removeItem(receiptKey);
    } catch {
      /* 現在の画面では閉じます。 */
    }
    receipt = null;
  }
</script>

<ProfileSetupShell>
  <Card wrapContent={false}>
    <h1 class="text-xl font-bold">アカウントの削除</h1>
    {#if receipt}
      <p role="status">
        {status === "complete" ? "アカウントの削除が完了しました。" : "退会手続きは処理中です。"}
      </p>
      <p>
        棋譜・結果は「退会したプレイヤー」の表記で残ります。このタブから削除状況を確認できます。
      </p>
      {#if status === "complete"}<Button onclick={closeReceipt}>確認を閉じる</Button>{/if}
    {:else if !user}
      <Button href="/login" reload={false}>登録した方法でログイン</Button>
    {:else}
      <p>
        現在のログイン：{user.name || "名前未設定"}{user.username ? `（@${user.username}）` : ""}
      </p>
      <p>
        プロフィール・認証情報・本人履歴・バッジ・個別計測・本人のフィードバック等を削除します。棋譜・結果・相手の記録は残り、あなたの旧名と画像は「退会したプレイヤー」に置き換わります。再登録しても旧記録は復元されません。
      </p>
      {#if confirmation?.changedAccount}
        <p role="alert">
          再認証したアカウントが削除対象と異なります。元のアカウントでログインし直してください。
        </p>
      {/if}
      {#if confirmation?.seated}
        <p>待機・対局中の部屋から退室してから削除してください。</p>
        <Button onclick={() => revision++}>退室後に確認</Button>
      {:else if confirmation?.verified && confirmation.additionalProvider}
        <p>削除を受け付ける前に、追加したログイン方法の連携解除に必要な認可を確認します。</p>
        <Button disabled={busy} pending={busy} onclick={() => reauth(true)}>
          追加した{loginProviderNames[confirmation.additionalProvider]}で再認可
        </Button>
      {:else if confirmation?.verified}
        <label class="flex items-start gap-2">
          <input
            type="checkbox"
            bind:checked={confirmed}
            disabled={busy}
          />削除対象と残る棋譜を確認し、アカウントを削除します。
        </label>
        <Button appearance="danger" disabled={busy || !confirmed} pending={busy} onclick={remove}>
          アカウントを削除
        </Button>
      {:else}
        <Button
          disabled={busy || confirmation?.changedAccount}
          pending={busy}
          onclick={() => reauth()}
        >
          登録した方法で再認証
        </Button>
      {/if}
    {/if}
    {#if !receipt}<Button appearance="quiet" disabled={busy} onclick={cancel}>
        削除手続きをやめる
      </Button>{/if}
    {#if error}
      <p role="alert" class="text-danger">{error}</p>
      <Button appearance="secondary" onclick={() => revision++}>再試行</Button>
    {/if}
  </Card>
</ProfileSetupShell>
