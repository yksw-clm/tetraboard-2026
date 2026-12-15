<script lang="ts">
  import type { Snippet } from "svelte";
  import type { participation } from "./participation.svelte.ts";
  import Card from "../ui/Card.svelte";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  let {
    state,
    disabled,
    entry,
  }: { state: ReturnType<typeof participation>; disabled: boolean; entry: Snippet } = $props();
  const data = $derived(state.data);
  const waiting = $derived(data.status === "waiting");
  const tournament = $derived(state.detail!.tournament);
</script>

<Card wrapContent={false} class="gap-4">
  <h2 class="text-lg font-bold">大会対局</h2>
  {#if state.expired && tournament.status === "active"}<p role="alert" class="text-sm text-danger">
      待機が切れました。対局するには、もう一度「対局する」を押してください。
    </p>{/if}
  {#if state.loading}<p role="status" class="text-sm text-muted">参加状態を確認しています…</p>
  {:else if data.controller === "other" || (data.status !== "idle" && !state.owned)}
    <p role="status" class="text-sm text-muted">
      {data.controller === "other"
        ? "別のタブでマッチング中"
        : "操作を再開するには、このタブへ引き継いでください。"}
    </p>
    <Button
      onclick={() => void state.claim(true)}
      {disabled}
      pending={state.pending === "controller"}
    >
      このタブで続ける
    </Button>
  {:else if tournament.status !== "active" && data.status !== "playing"}
    <p class="text-sm text-muted">
      新しい対局の受付は終了しました。進行中の対局と結果保存の完了を待っています。
    </p>
    <Button disabled appearance="secondary" class="min-h-12! w-full">対局受付終了</Button>
  {:else if data.status === "matched" || data.status === "playing"}
    <p role="status" class="text-sm text-muted">
      {state.room
        ? "対戦相手が集まりました。ルームへの入室を準備しています。"
        : "参加中の対局があります。参加資格を保存したタブから戻れます。"}
    </p>
    {#if data.status === "playing" && state.room}<Button onclick={() => void state.claim(false)}>
        参加中の対局へ
      </Button>{/if}
  {:else}
    <div role="status" class="text-sm leading-relaxed">
      {#if waiting}<p class="font-bold text-brand">対戦相手を探しています...</p>{/if}
      <p class={waiting ? "mt-1 text-xs text-muted" : "text-muted"}>
        現在{tournament.waitingCount}人が待機中です。4人そろったら入室のご案内が表示されます。
      </p>
      {#if waiting}<p class="mt-1 text-xs text-muted">
          このページを開いたままお待ちください。4人そろうと自動で入室します。スマートフォンでほかのアプリに切り替えたり、画面を消したりすると、待機が切れることがあります。
        </p>{/if}
    </div>
    {#if data.entered}
      <Button
        onclick={() => void (waiting ? state.cancel() : state.queue())}
        appearance={waiting ? "secondary" : "primary"}
        {disabled}
        pending={state.pending === "queue" || state.pending === "cancel"}
        class="min-h-12! w-full"
      >
        <Icon name={waiting ? "close" : "join"} />{waiting ? "取り消す" : "対局する"}
      </Button>
    {:else}{@render entry()}{/if}
  {/if}
</Card>
