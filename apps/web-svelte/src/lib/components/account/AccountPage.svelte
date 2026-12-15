<script lang="ts">
  import { untrack } from "svelte";
  import { page } from "$app/state";
  import { match } from "$app/paths";
  import { goto } from "$app/navigation";
  import { shouldReloadPage } from "../../navigation.ts";
  import { replaceReactPage } from "../../client/reactNavigation.ts";
  import {
    readRegistrationReturn,
    clearRegistrationReturn,
  } from "../../client/registrationReturn.ts";
  import { readGuestRegistration } from "../../client/guestRegistration.ts";
  import { checkingSession, latestSessionCheck, session } from "../../client/session.svelte.ts";
  import type { SessionState } from "../../client/session.ts";
  import type { AccountState, Selection } from "./selection.ts";
  import { consumeSupporterSetupReturn } from "../../client/guestMerge.ts";
  import { consumeCheckout, finishSetup } from "./supporter.ts";
  import AccountShell from "./AccountShell.svelte";
  import AccountStatus from "./AccountStatus.svelte";
  import AccountProfile from "./AccountProfile.svelte";

  let {
    selection,
    navState,
    update,
  }: {
    selection: Selection;
    navState: AccountState;
    update: (changes: AccountState, url?: URL) => void;
  } = $props();
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
  const identity = $derived(
    user &&
      JSON.stringify([
        user.profileId ?? user.username,
        !!user.isGuest,
        user.viewerRef,
        user.entryRef,
      ]),
  );
  const merge = $derived(page.url.searchParams.has("guestMerge"));
  const arrival = untrack(() => page.url.searchParams.get("supporter"));
  const checkoutPage = untrack(() => arrival !== null || navState.supporterCheckoutReturn === true);
  const handoff = checkoutPage ? null : readGuestRegistration();
  const completing = $derived(handoff && !(handoff.linkGuest && merge));
  let checkout = $state.raw<ReturnType<typeof consumeCheckout>>();
  let failedSession = $state.raw<SessionState>();
  const failed = $derived(failedSession === session.current);
  const destination = $derived.by(() => {
    if (
      merge ||
      checkoutPage ||
      handoff ||
      !user?.profileCompleted ||
      user.isGuest ||
      checkingSession() ||
      failed
    )
      return null;
    return readRegistrationReturn();
  });
  let pendingSetup = $state(false);
  let hadUser = false;
  $effect(() => {
    if (checkout && (checkout.owner !== user?.profileId || checkout.viewer !== user.viewerRef))
      checkout = null;
  });
  if (arrival !== null) {
    const url = new URL(page.url.href);
    url.searchParams.delete("supporter");
    untrack(() => update({ supporterCheckoutReturn: true }, url));
  }
  $effect(() => {
    if (!checkingSession()) return;
    const current = session.current;
    void latestSessionCheck()?.promise.then((ok) => {
      failedSession = ok ? undefined : current;
    });
  });
  $effect(() => {
    if (user) hadUser = true;
    if (checkingSession() || failed || session.current.status === "loading") return;
    if (arrival !== null && untrack(() => checkout) === undefined)
      checkout = consumeCheckout(arrival, user);
    if (completing) return;
    if (session.current.status === "signed-out") {
      const login = { sessionLost: hadUser };
      if (shouldReloadPage("/login", page.data.passThroughRouteIds))
        replaceReactPage("/login", login);
      else void goto("/login", { replace: true, state: login });
      return;
    }
    if (!user) return;
    if (!user.profileCompleted) {
      // 通常の初回設定は殻が担当し、決済からの復帰だけここで扱う。
      if (checkoutPage) window.location.replace("/account/setup");
      return;
    }
    if (checkoutPage || merge || user.isGuest || handoff) return;

    const saved = destination;
    clearRegistrationReturn();
    if (saved?.oauthStarted) {
      consumeSupporterSetupReturn();
      const current = user;
      const { path } = saved;
      const controller = new AbortController();
      void match(new URL(path, page.url.href)).then((route) => {
        if (controller.signal.aborted || current !== user) return;
        const data = { registrationReturn: saved };
        if (!route || shouldReloadPage(route.id, page.data.passThroughRouteIds))
          replaceReactPage(path, data);
        else void goto(path, { replace: true, persistState: true, state: data });
      });
      return () => controller.abort();
    }
    const controller = new AbortController();
    const done = finishSetup(user.viewerRef, controller.signal);
    if (done) {
      pendingSetup = true;
      void done.finally(() => {
        if (!controller.signal.aborted) pendingSetup = false;
      });
    }
    return () => {
      controller.abort();
      pendingSetup = false;
    };
  });
</script>

{#snippet status()}
  <AccountShell
    game={selection.game}
    onchange={(game) => update({ accountSelection: { ...selection, game } })}
  >
    <AccountStatus />
  </AccountShell>
{/snippet}
{#if completing && handoff}
  {#await import("./GuestRegistrationCompletion.svelte")}
    <p role="status">登録の状態を確認しています…</p>
  {:then guest}
    <guest.default flow={handoff}>{@render status()}</guest.default>
  {/await}
{:else if pendingSetup}
  <p role="status">サポーターの状態を確認しています…</p>
{:else if user?.profileCompleted && !destination?.oauthStarted}
  {#key identity}
    <AccountProfile
      {user}
      {selection}
      {navState}
      {update}
      {failed}
      checkout={checkout?.owner === user.profileId && checkout?.viewer === user.viewerRef
        ? checkout?.kind
        : undefined}
    />
  {/key}
{:else}
  {@render status()}
{/if}
