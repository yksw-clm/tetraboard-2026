<script lang="ts">
  import { page } from "$app/state";
  import { match } from "$app/paths";
  import { shouldReloadPage } from "#lib/navigation.ts";
  import { goto } from "$app/navigation";
  import { viewerKey } from "../posts/board.svelte.ts";
  import LoginShell from "./LoginShell.svelte";
  import { session } from "#lib/client/session.svelte.ts";
  import { socialSignIn } from "#lib/client/socialSignIn.svelte.ts";
  import { hasRecentXSignIn, rememberXSignIn } from "#lib/client/socialProviders.ts";
  import {
    clearRegistrationReturn,
    readRegistrationReturn,
    saveRegistrationReturn,
  } from "#lib/client/registrationReturn.ts";
  import { readGuestRegistration } from "#lib/client/guestRegistration.ts";
  import { replaceReactPage } from "#lib/client/reactNavigation.ts";
  import SocialSignInButtons from "#lib/components/SocialSignInButtons.svelte";
  import RegistrationBenefits from "#lib/components/account/RegistrationBenefits.svelte";
  import Button from "#lib/components/ui/Button.svelte";
  import Card from "#lib/components/ui/Card.svelte";

  let { accountStatus }: { accountStatus: import("svelte").Snippet } = $props();
  const destination = readRegistrationReturn();
  // React で保存した下書きには閲覧者がないため、ログイン画面を開いた本人に限る。
  const boardReturnViewer = destination?.boardDraftViewer ?? viewerKey();
  const handoff = readGuestRegistration();
  const fromX = hasRecentXSignIn();
  const params = $derived(page.url.searchParams);
  const admin = $derived(params.get("destination") === "admin");
  const error = $derived(params.get("error"));
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
  const sessionLost = $derived(
    (page.state as { sessionLost?: boolean }).sessionLost || window.history.state?.usr?.sessionLost,
  );
  const signIn = socialSignIn("login-page", null, () => (admin ? "admin" : destination));
  rememberXSignIn(false);
  $effect(() => {
    if (error !== null && destination && !admin) saveRegistrationReturn(destination, false);
  });
  $effect(() => {
    if (!admin && !handoff && (session.current.status === "signed-out" || user?.isGuest))
      signIn.trackEntry();
  });
  const completing = $derived(handoff && !admin && (!user || error !== null || handoff.linkGuest));
  // 未設定の場合は殻だけが移動する。
  const redirect = $derived.by(() => {
    if (completing || !user || user.isGuest || error !== null) return;
    if (admin) return params.get("reauth") === "google" ? undefined : "/admin";
    if (user.profileCompleted) return "/account";
  });
  $effect(() => {
    if (redirect) window.location.replace(redirect);
  });
  const xError = $derived(
    fromX && !admin && error === "unable_to_get_user_info"
      ? "Xから本人の情報を受け取れませんでした。時間をおいてもう一度お試しください。GoogleまたはDiscordを連携済みの場合は、そちらでもログインできます。"
      : null,
  );
  function errorText(code: string | null) {
    switch (code) {
      case "email_not_found":
        return "Discordからメールアドレスを取得できませんでした。メールを設定したDiscordアカウントか、Googleで続けてください。";
      case "account_not_linked":
        return "このメールアドレスは別の方法で登録されています。最初に登録した方法でログインしてください。アカウントの自動連携は行いません。";
      case "state_mismatch":
        return "ログインの途中でこのサイトのデータが消えたため、完了できませんでした。Braveをお使いの場合は、Shieldsの「このサイトを閉じたら忘れる」をオフにしてから、もう一度お試しください。ログイン先の画面で時間がかかった場合も、もう一度お試しください。";
      default:
        return "ログインを完了できませんでした。キャンセルした場合も、もう一度お試しいただけます。";
    }
  }
  async function back() {
    if (!destination) return;
    const route = await match(new URL(destination.path, page.url.href));
    clearRegistrationReturn();
    // React に渡すときも別の閲覧者に本文や URL の添付を残さない。
    const changedViewer = destination.boardDraft && boardReturnViewer !== viewerKey();
    const path = changedViewer
      ? new URL(destination.path, page.url.href).pathname
      : destination.path;
    const state = changedViewer
      ? {}
      : {
          registrationReturn: destination,
          ...(destination.boardDraft ? { boardReturnViewer } : {}),
        };
    if (!route || shouldReloadPage(route.id, page.data.passThroughRouteIds))
      replaceReactPage(path, state);
    else await goto(path, { replace: true, persistState: true, state });
  }
</script>

{#if completing && handoff}
  {#await import("#lib/components/account/GuestRegistrationCompletion.svelte") then guest}
    <guest.default flow={handoff} signInError={xError} />
  {/await}
{:else if session.current.status === "loading" || session.current.status === "error"}
  {@render accountStatus()}
{:else if redirect}
  {#if admin}<p role="status">管理画面へ移動しています…</p>{/if}
{:else}
  <LoginShell>
    <Card class="gap-6 p-6!" wrapContent={false}>
      <div class="card__header items-center text-center">
        <h1 class="text-2xl font-bold">{admin ? "管理画面へログイン" : "登録・ログイン"}</h1>
        {#if admin}<p class="text-sm text-muted">Googleアカウントでログインしてください。</p>{/if}
      </div>
      <div class="card__content flex flex-col gap-5">
        {#if !admin}<RegistrationBenefits />{/if}
        {#if sessionLost}<p role="alert" class="text-sm text-danger">
            ログイン状態が失われました。もう一度ログインしてください。
          </p>{/if}
        {#if signIn.message || error !== null}<p role="alert" class="text-sm text-danger">
            {signIn.message ?? xError ?? errorText(error)}
          </p>{/if}
        <SocialSignInButtons {signIn} adminOnly={admin} responsive consentAbove />
        {#if !admin}<p class="m-0 text-xs leading-relaxed text-muted">
            初めて利用する場合はアカウントを作成し、名前・ID・任意のアイコンを設定します。登録せずに遊ぶこともできます。
          </p>{/if}
        {#if destination && !admin}<Button
            appearance="quiet"
            disabled={!!signIn.pending}
            onclick={back}
          >
            元の画面へ戻る
          </Button>{/if}
      </div>
    </Card>
  </LoginShell>
{/if}
