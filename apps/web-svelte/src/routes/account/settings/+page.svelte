<script lang="ts">
  import { onMount } from "svelte";
  import ProfileSetupShell from "#lib/components/account/ProfileSetupShell.svelte";
  import AccountStatus from "#lib/components/account/AccountStatus.svelte";
  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });
</script>

<svelte:head>
  <title>TetraBoard</title>
  <meta property="og:site_name" content="TetraBoard" />
  <meta name="robots" content="noindex,follow" />
</svelte:head>

{#snippet status()}
  <ProfileSetupShell><AccountStatus /></ProfileSetupShell>
{/snippet}

{#if mounted}
  {#await import("#lib/components/account/AccountSettings.svelte")}
    {@render status()}
  {:then content}
    <content.default />
  {/await}
{:else}
  {@render status()}
{/if}
