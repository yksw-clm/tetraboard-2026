<script lang="ts">
  import { useFullscreen } from "../../pageShell.ts";
  import { onMount, untrack } from "svelte";
  import type { RegistrationStatus } from "@tetraboard/protocol";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { session, loadSession } from "../../client/session.svelte.ts";
  import { socialSignIn } from "../../client/socialSignIn.svelte.ts";
  import type { SocialProvider } from "../../client/socialProviders.ts";
  import { clearRegistrationReturn } from "../../client/registrationReturn.ts";
  import { replaceReactPage } from "../../client/reactNavigation.ts";
  import {
    cancelGuestRegistration,
    clearGuestRegistration,
    commitRegistrationMembership,
    completeGuestRegistration,
    getGuestRegistration,
    registrationRoomPath,
    type GuestRegistration,
  } from "../../client/guestRegistration.ts";
  import Card from "../ui/Card.svelte";
  import Button from "../ui/Button.svelte";
  import SocialSignInButtons from "../SocialSignInButtons.svelte";
  let {
    flow,
    children,
    signInError = null,
  }: {
    children?: import("svelte").Snippet;
    flow: GuestRegistration;
    signInError?: string | null;
  } = $props();
  if (!untrack(() => children)) useFullscreen();
  const signIn = socialSignIn(
    "room-result",
    untrack(() => flow.game),
    () => registrationRoomPath(flow),
  );
  let now = $state(Date.now());
  let status = $state.raw<RegistrationStatus>();
  let message = $state<string>();
  let working = $state<"checking" | "complete" | "cancel" | null>("checking");
  let retry = $state(0);
  let finishing = false;
  const accountError = $derived(
    session.current.status === "error"
      ? "ログイン状態を確認できません。再試行してください。"
      : null,
  );
  const busy = $derived(
    !!((!accountError && working) || signIn.pending || session.current.status === "loading"),
  );
  const remaining = $derived(
    Math.max(0, Math.ceil(((status?.holdUntilMs ?? flow.holdUntilMs ?? now) - now) / 1000)),
  );
  function ended(value?: RegistrationStatus) {
    return (
      value?.seat === "cancelled" ||
      (!!value && ["expired", "retired", "conflict"].includes(value.record))
    );
  }
  const terminal = $derived(ended(status));
  const setupIdentity = $derived(status?.identity === "profile_required");
  const setup = $derived(
    setupIdentity &&
      !terminal &&
      !(session.current.status === "signed-in" && session.current.user.profileCompleted),
  );
  onMount(() => {
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });
  $effect(() => {
    void retry;
    if (session.current.status === "loading" || accountError || finishing) return;
    const controller = new AbortController();
    void check(controller.signal);
    return () => controller.abort();
  });
  async function check(signal: AbortSignal) {
    working = "checking";
    try {
      const current = await getGuestRegistration(flow, signal);
      if (signal.aborted) return;
      status = current;
      message = undefined;
      if (current.identity !== "ready" || ended(current)) return;
      working = "complete";
      const next = await completeGuestRegistration(flow);
      if (signal.aborted) return;
      status = next;
      if (next.identity !== "ready") return;
      if (next.seat === "complete") {
        commitRegistrationMembership(flow, next);
        finishing = true;
        replaceReactPage(registrationRoomPath(flow), {
          registrationResult: {
            matchId: flow.matchId,
            record: next.record,
            linkedGuest: flow.linkGuest,
          },
        });
      } else if (
        ["expired", "unavailable"].includes(next.seat) &&
        ["complete", "pending"].includes(next.record)
      ) {
        message = flow.linkGuest
          ? "アカウントを連携しました。席の保持期限が過ぎたため、記録はマイページで確認できます。"
          : "この対局の引継ぎを受け付けました。席の保持期限が過ぎたため、棋譜から確認できます。";
      }
    } catch (error) {
      if (!signal.aborted)
        message =
          error instanceof Error
            ? error.message
            : working === "complete"
              ? "登録の引継ぎを完了できませんでした。"
              : "登録を確認できませんでした。";
    } finally {
      if (!signal.aborted) working = null;
    }
  }
  function clear() {
    clearGuestRegistration(flow);
    clearRegistrationReturn();
  }
  async function cancel() {
    if (busy || finishing) return;
    finishing = true;
    working = "cancel";
    message = undefined;
    try {
      await cancelGuestRegistration(flow, setupIdentity);
      await loadSession();
      if (session.current.status === "error")
        throw new Error("ログイン状態を確認できません。再試行してください。");
      clear();
      replaceReactPage(registrationRoomPath(flow), { registrationCancelledMatchId: flow.matchId });
    } catch (error) {
      finishing = false;
      working = null;
      message = error instanceof Error ? error.message : "登録を中止できませんでした。";
    }
  }
  async function retrySignIn(provider: SocialProvider) {
    if (!busy && !(await signIn.start(provider, flow))) await cancel();
  }
</script>

<svelte:element
  this={children ? "div" : "main"}
  class="mx-auto flex w-full max-w-[640px] flex-col gap-5 px-5 py-6"
>
  <Card class="gap-3" wrapContent={false}>
    <h1 class="text-xl font-bold">
      {flow.linkGuest ? "ゲストアカウントを連携する" : "この対局をアカウントに引き継ぐ"}
    </h1>
    {#if working}<p role="status">
        {working === "cancel"
          ? "登録を中止しています…"
          : working === "complete"
            ? "対局の記録と席を引き継いでいます…"
            : "登録の状態を確認しています…"}
      </p>{/if}
    {#if status?.seat === "held"}
      <p class="text-sm text-muted">
        {remaining > 0
          ? `席をあと${Math.floor(remaining / 60)}分${remaining % 60}秒保持します。登録後は同じ席で再戦できます。`
          : flow.linkGuest
            ? "席の保持期限が過ぎました。"
            : "席の保持期限が過ぎました。対局の記録は登録開始から1時間以内なら引き継げます。"}
      </p>
    {/if}
    {#if status?.identity === "mismatch"}<p role="alert">
        登録開始時のログイン状態と異なります。手続きを中止し、元の結果からやり直してください。期限は延長されません。
      </p>{/if}
    {#if status?.seat === "expired" && !terminal}<p role="status">
        席の保持期限が過ぎたため、同じ席への復帰はできません。この対局の記録は引き継げます。
      </p>{/if}
    {#if status?.seat === "conflict"}<p role="alert">
        このアカウントは別のルームに参加中です。そちらを退室して再試行してください。今回の対局記録は引継ぎの対象です。
      </p>{/if}
    {#if terminal}<p role="status">
        {status?.seat === "cancelled"
          ? "この登録手続きは中止されています。"
          : status?.record === "conflict"
            ? "対局の参加条件を確認した結果、このアカウントにはこの対局を引き継げません。"
            : "この対局を引き継ぐ期限が過ぎたか、引継ぎの対象ではなくなりました。"}
      </p>{/if}
    {#if message || signIn.message || accountError || signInError}<p role="alert">
        {message ?? signIn.message ?? accountError ?? signInError}
      </p>{/if}
    {#if status?.identity === "unverified" && !terminal && (!flow.linkGuest || status.seat === "held")}
      <SocialSignInButtons {signIn} {busy} onSignIn={retrySignIn} responsive consentAbove />
    {/if}
    {#if setup && !children}
      <Button href="/account/setup">プロフィールを作成する</Button>
    {/if}
    {#if message || accountError || status?.seat === "conflict" || status?.identity === "mismatch"}
      <Button
        disabled={busy}
        onclick={() => {
          if (accountError) void loadSession();
          else retry++;
        }}
      >
        再試行
      </Button>
    {/if}
    {#if status && ["pending", "complete"].includes(status.record) && status.seat !== "complete"}
      <Button
        href={status.record === "complete" ? "/account/matches/" + flow.matchId : "/account"}
        onclick={clear}
      >
        {status.record === "complete" ? "棋譜を見る" : "マイページへ"}
      </Button>
    {/if}
    {#if (!terminal || setupIdentity || status?.seat === "held" || status?.seat === "conflict") && (!flow.linkGuest || status?.identity === "unverified" || !status) && status?.seat !== "complete"}
      <Button appearance="secondary" disabled={busy} onclick={cancel}>
        {setupIdentity ? "登録をやめてゲストに戻る" : "手続きを中止してルームへ戻る"}
      </Button>
    {/if}
    {#if terminal}
      <Button
        href={setupIdentity ? "/account/setup" : gameCatalog[flow.game].lobbyPath}
        onclick={clear}
      >
        {setupIdentity ? "プロフィール作成だけを続ける" : "ロビーへ戻る"}
      </Button>
    {/if}
  </Card>
  {#if setup && children}
    <fieldset class="min-w-0 border-0 p-0 m-0" disabled={busy}>
      {@render children()}
    </fieldset>
  {/if}
</svelte:element>
