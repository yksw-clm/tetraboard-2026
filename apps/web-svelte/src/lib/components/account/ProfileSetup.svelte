<script lang="ts">
  import { untrack } from "svelte";
  import type { SessionState } from "#lib/client/session.ts";
  import type { AccountProfile } from "@tetraboard/protocol";
  import { readSetupProfile } from "#lib/client/profile.ts";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { checkingSession, latestSessionCheck, loadSession, session } from "#lib/client/session.svelte.ts";
  import { readGuestRegistration } from "#lib/client/guestRegistration.ts";
  import { replaceReactPage } from "#lib/client/reactNavigation.ts";
  import { shouldReloadPage } from "#lib/navigation.ts";
  import ProfileSetupShell from "./ProfileSetupShell.svelte";
  import AccountStatus from "./AccountStatus.svelte";
  import ProfileForm from "./ProfileForm.svelte";
  import Card from "../ui/Card.svelte";

  const handoff = readGuestRegistration();
  const completing = $derived(
    handoff && !(handoff.linkGuest && page.url.searchParams.has("guestMerge")),
  );
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
  const identity = $derived(
    user && !user.profileCompleted
      ? JSON.stringify([user.viewerRef, user.profileId, user.username])
      : null,
  );
  let profile = $state.raw<AccountProfile>();
  let failed = $state(false);
  let failedSession = $state.raw<SessionState>();
  const checkFailed = $derived(failedSession === session.current);
  let attempt = $state(0);

  $effect(() => {
    // 同じ本人の再確認では下書きを作り直しません。
    const current = identity && untrack(() => user);
    void attempt;
    profile = undefined;
    failed = false;
    if (!current) return;
    const controller = new AbortController();
    void readSetupProfile(current, controller.signal).then(
      (details) => {
        if (controller.signal.aborted) return;
        if (details) profile = details;
        else failed = true;
      },
      () => {
        if (!controller.signal.aborted) failed = true;
      },
    );
    return () => controller.abort();
  });

  // 復帰時に殻が行う確認の結果だけを受け取り、失敗してもフォームを外しません。
  $effect(() => {
    if (!checkingSession()) return;
    const current = session.current;
    void latestSessionCheck()?.promise.then((ok) => {
      failedSession = ok ? undefined : current;
    });
  });

  async function retry() {
    if (failed) attempt++;
    if (checkFailed) await loadSession(fetch, true);
  }

  let hadUser = false;
  $effect(() => {
    if (user) hadUser = true;
    if (completing || checkingSession() || checkFailed) return;
    if (session.current.status === "signed-out") {
      const state = { sessionLost: hadUser };
      if (shouldReloadPage("/login", page.data.passThroughRouteIds))
        replaceReactPage("/login", state);
      else void goto("/login", { replace: true, state });
    } else if (user?.profileCompleted) replaceReactPage("/account", {});
  });
</script>

{#snippet content()}
  <ProfileSetupShell>
    {#if failed || checkFailed}
      <AccountStatus {retry} />
    {:else if !profile}
      <AccountStatus />
    {/if}
    {#if user && profile && !user.profileCompleted}
      <Card wrapContent={false}>
        <div class="card__header">
          <h1 class="text-2xl font-bold">プロフィールを作成</h1>
          <p class="text-sm text-muted">名前とIDを設定し、好きなアイコンを選んでください。</p>
        </div>
        <div class="card__content">
          <ProfileForm user={profile} setup />
        </div>
      </Card>
    {/if}
  </ProfileSetupShell>
{/snippet}

{#if completing && handoff}
  {#await import("./GuestRegistrationCompletion.svelte")}
    <p role="status">登録の状態を確認しています…</p>
  {:then guest}
    <guest.default flow={handoff}>
      {@render content()}
    </guest.default>
  {/await}
{:else}
  {@render content()}
{/if}
