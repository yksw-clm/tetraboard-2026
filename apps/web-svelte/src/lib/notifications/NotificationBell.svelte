<script lang="ts">
  import { session, loadSession } from "../client/session.svelte.ts";
  import Button from "../components/ui/Button.svelte";
  import Icon from "../components/ui/Icon.svelte";
  import type { NotificationCenter } from "./notificationCenter.ts";
  import { useNotifications } from "./centerContext.ts";
  const notifications = useNotifications();
  let center = $state.raw<NotificationCenter>();
  let status = $state.raw<ReturnType<NotificationCenter["store"]["getSnapshot"]>>();
  let open = $state(false);
  const preload = () => import("./NotificationDialog.svelte");
  $effect(() => {
    const state = session.current;
    if (state.status === "loading" || state.status === "error") return;
    const user = state.status === "signed-in" ? state.user : null;
    const key = JSON.stringify([user?.profileId ?? user?.username ?? null, user?.viewerRef]);
    let alive = true;
    let dispose: (() => void) | undefined;
    void import("./notificationCenter.ts").then(({ createNotificationCenter }) => {
      if (!alive) return;
      const current = createNotificationCenter(
        key,
        !user,
        preload,
        user ? () => void loadSession() : undefined,
      );
      center = current;
      if (notifications) notifications.center = current;
      const unsubscribe = current.store.subscribe(() => (status = current.store.getSnapshot()));
      const stop = current.watch();
      dispose = () => {
        stop();
        unsubscribe();
        current.dispose();
      };
    });
    return () => {
      alive = false;
      dispose?.();
      center = undefined;
      if (notifications) notifications.center = undefined;
      status = undefined;
      open = false;
    };
  });
</script>

<Button
  appearance="quiet"
  size="compact"
  disabled={!center}
  label={status?.data?.hasUnread ? "お知らせ（未読あり）" : "お知らせ"}
  expanded={open}
  class="relative size-11 min-w-11 p-0!"
  onfocus={preload}
  onpointerenter={preload}
  onclick={() => (open = true)}
>
  <Icon name="bell" />
  {#if status?.data?.hasUnread}<span
      aria-hidden="true"
      class="absolute right-2 top-2 size-2 rounded-full bg-red-600"
    ></span>{/if}
</Button>
{#if status?.error && !status.data}<span role="status" class="sr-only">
    お知らせを更新できませんでした。
  </span>{/if}
{#if open && center}
  {#await preload()}<span role="status" class="sr-only">お知らせを読み込んでいます…</span>
  {:then { default: Dialog }}<Dialog
      {center}
      storageError={status?.data?.storageError ?? false}
      onclose={() => (open = false)}
    />
  {/await}
{/if}
