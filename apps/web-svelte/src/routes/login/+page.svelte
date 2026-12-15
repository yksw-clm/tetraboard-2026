<script lang="ts">
  import { onMount } from "svelte";
  import LoginShell from "#lib/components/account/LoginShell.svelte";
  import { session, loadSession } from "#lib/client/session.svelte.ts";
  import { loginProviders } from "#lib/client/socialProviders.ts";
  import Button from "#lib/components/ui/Button.svelte";
  import Card from "#lib/components/ui/Card.svelte";
  let retrying = $state(false);
  let handoff = $state(false);
  onMount(() => {
    handoff = hasHandoff();
    return loginProviders.subscribe(() => {});
  });
  function hasHandoff() {
    try {
      return !!sessionStorage.getItem("tetraboard:guest-registration");
    } catch {
      return false;
    }
  }
</script>

<svelte:head>
  <title>TetraBoard</title>
  <meta property="og:site_name" content="TetraBoard" />
  <meta name="robots" content="noindex,follow" />
</svelte:head>

{#snippet status()}
  <LoginShell>
    {#if session.current.status === "error"}
      <Card>
        <p role="alert">ログイン状態を確認できません。再試行してください。</p>
        <Button
          pending={retrying}
          disabled={retrying}
          onclick={async () => {
            retrying = true;
            await loadSession();
            retrying = false;
          }}
        >
          再試行
        </Button>
      </Card>
    {:else}
      <p role="status">ログイン状態を確認しています…</p>
    {/if}
  </LoginShell>
{/snippet}
{#if !handoff && (session.current.status === "loading" || session.current.status === "error")}
  {@render status()}
{:else}
  {#await import("#lib/components/account/LoginContent.svelte")}
    {@render status()}
  {:then content}
    <content.default accountStatus={status} />
  {/await}
{/if}
