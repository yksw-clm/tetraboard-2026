<script lang="ts">
  import { untrack } from "svelte";
  let {
    joinedAtMs,
    estimatedMatchAtMs,
    serverNowMs,
    receivedAtMs,
  }: {
    joinedAtMs: number;
    estimatedMatchAtMs?: number;
    serverNowMs: number;
    receivedAtMs: number;
  } = $props();
  let now = $state(0);
  let deadline = $state<number>();
  $effect(() => {
    const estimate = estimatedMatchAtMs;
    if (estimate !== undefined) deadline = Math.min(untrack(() => deadline) ?? Infinity, estimate);
  });
  $effect(() => {
    const server = serverNowMs,
      received = receivedAtMs;
    const update = () => (now = Math.max(now, server + Math.max(0, performance.now() - received)));
    untrack(update);
    const timer = window.setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  });
  const current = $derived(Math.max(now, serverNowMs));
  const remaining = $derived(deadline === undefined ? 0 : Math.ceil((deadline - current) / 1000));
  const elapsed = $derived(Math.max(0, Math.floor((current - joinedAtMs) / 1000)));
</script>

<div class="flex flex-col gap-1">
  <p role="status">
    {deadline !== undefined && deadline <= current
      ? "引き続き対戦相手を探しています…"
      : "対戦相手を探しています…"}
  </p>
  <p class="text-sm text-muted tabular-nums" aria-live="off">
    {estimatedMatchAtMs !== undefined && remaining > 0
      ? `マッチングの目安：あと約${remaining}秒`
      : `待機時間：${elapsed}秒`}
  </p>
</div>
