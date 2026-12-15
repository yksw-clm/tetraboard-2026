<script lang="ts">
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import {
    checkingSession,
    session,
    latestSessionCheck,
    loadSession,
  } from "#lib/client/session.svelte.ts";
  import type { SessionState } from "#lib/client/session.ts";
  import AccountStatus from "./AccountStatus.svelte";
  import ProfileSetupShell from "./ProfileSetupShell.svelte";
  import RegisteredSettings from "./RegisteredSettings.svelte";
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
  const merge = $derived(page.url.searchParams.get("guestMerge") === "1");
  let hadUser = false;
  let failedSession = $state.raw<SessionState>();
  const failed = $derived(failedSession === session.current);
  const waiting = $derived(
    checkingSession() ||
      session.current.status === "loading" ||
      session.current.status === "error" ||
      failed,
  );
  $effect(() => {
    if (!checkingSession()) return;
    const current = session.current;
    void latestSessionCheck()?.promise.then((ok) => {
      failedSession = ok ? undefined : current;
    });
  });
  $effect(() => {
    if (user) hadUser = true;
    if (waiting) return;
    if (!user) void goto("/login", { replace: true, state: { sessionLost: hadUser } });
    else if (user.isGuest) void goto("/account", { replace: true });
    else if (merge)
      void goto(user.profileCompleted ? "/account?guestMerge=1" : "/account/setup?guestMerge=1", {
        replace: true,
      });
  });
</script>

{#snippet status()}
  <AccountStatus retry={failed ? () => loadSession(fetch, true) : undefined} />
{/snippet}
{#if user && !user.isGuest && !merge}
  {#key user.profileId ?? user.username}
    <RegisteredSettings {user} {waiting} {status} />
  {/key}
{:else if waiting}
  <ProfileSetupShell>{@render status()}</ProfileSetupShell>
{/if}
