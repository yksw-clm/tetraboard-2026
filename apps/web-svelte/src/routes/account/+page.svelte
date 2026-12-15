<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import AccountShell from "#lib/components/account/AccountShell.svelte";
  import AccountStatus from "#lib/components/account/AccountStatus.svelte";
  import { readSelection, type AccountState } from "#lib/components/account/selection.ts";
  let navState = $state.raw<AccountState>();
  const selection = $derived(readSelection(navState ?? {}));
  $effect(() => {
    const returning = page.data.loginProviderReturn;
    if (returning)
      void goto("/account/settings", {
        replace: true,
        persistState: true,
        state: {
          loginProviderResult: returning.result,
          loginProviderAttemptId: returning.attemptId,
        },
      });
  });
  onMount(() => {
    navState = { ...window.history.state?.usr, ...page.state };
  });
  function update(changes: AccountState, url?: URL) {
    navState = { ...navState, ...changes };
    void goto(url ?? page.url.href, {
      replace: true,
      persistState: true,
      state: navState,
      shallow: !url,
      reset: false,
    });
  }
</script>

<svelte:head>
  <title>TetraBoard</title>
  <meta property="og:site_name" content="TetraBoard" />
  <meta name="robots" content="noindex,follow" />
</svelte:head>
{#snippet status()}
  <AccountShell
    game={selection.game}
    onchange={(game) => update({ accountSelection: { ...selection, game } })}
  >
    <AccountStatus />
  </AccountShell>
{/snippet}
{#if navState && !page.data.loginProviderReturn}
  {#await import("#lib/components/account/AccountPage.svelte")}
    {@render status()}
  {:then content}
    <content.default {selection} {navState} {update} />
  {/await}
{:else}
  {@render status()}
{/if}
