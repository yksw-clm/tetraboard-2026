<script lang="ts">
  import { session, loadSession } from "#lib/client/session.svelte.ts";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";
  let { retry }: { retry?: () => Promise<void> } = $props();
  let retrying = $state(false);
</script>

{#if retry || session.current.status === "error"}
  <Card>
    <p role="alert">ログイン状態を確認できません。再試行してください。</p>
    <Button
      pending={retrying}
      disabled={retrying}
      onclick={async () => {
        retrying = true;
        await (retry ? retry() : loadSession());
        retrying = false;
      }}
    >
      再試行
    </Button>
  </Card>
{:else}
  <p role="status">ログイン状態を確認しています…</p>
{/if}
