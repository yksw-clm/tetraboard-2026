<script lang="ts">
  import { goto } from "$app/navigation";
  import { session, loadSession } from "../client/session.svelte.ts";
  import { beginLogin } from "../client/account.ts";
  import { logout } from "../client/logout.ts";
  import { login, accountItems } from "../navigation.ts";
  import Button from "./ui/Button.svelte";
  import Avatar from "./ui/Avatar.svelte";
  import Icon from "./ui/Icon.svelte";
  import Popup from "./ui/Popup.svelte";
  import Spinner from "./ui/Spinner.svelte";
  let { frame }: { frame?: "gold" } = $props();
  let busy = $state(false);
  let message = $state("");
  async function action(value: string) {
    if (busy) return;
    if (value !== "logout") {
      if (value === "/account/settings") await goto(value);
      else location.assign(value);
      return;
    }
    busy = true;
    message = "";
    try {
      await logout();
    } catch (error) {
      message = error instanceof Error ? error.message : "ログアウトできませんでした。";
      busy = false;
    }
  }
</script>

{#if session.current.status === "loading"}<span class="text-xs text-muted" role="status">
    確認中…
  </span>
{:else if session.current.status === "error"}<Button
    appearance="quiet"
    size="compact"
    pending={busy}
    onclick={async () => {
      busy = true;
      await loadSession();
      busy = false;
    }}
  >
    再試行
  </Button>
{:else if session.current.status === "signed-out"}<Button
    href={login}
    size="compact"
    onclick={() => beginLogin("account-menu", null)}
  >
    登録・ログイン
  </Button>
{:else}
  {@const user = session.current.user}
  <div class="relative min-w-0">
    <Popup
      label={(user.name || "プロフィール未設定") + "のアカウントメニュー"}
      items={accountItems(session.current).map((item) => ({ ...item, disabled: busy }))}
      disabled={busy}
      onaction={action}
      triggerClass="dropdown__trigger flex min-h-12 max-w-[290px] items-center gap-3 rounded-full border border-solid border-line bg-white p-1.5 pr-3 text-ink cursor-pointer [@media(max-width:650px)]:gap-1.5 [@media(max-width:650px)]:pr-2"
    >
      {#snippet triggerContent()}
        <Avatar src={user.avatarUrl} {frame} />
        <span class="min-w-0 text-left [@media(max-width:1023px)]:hidden">
          <span class="block truncate text-[15px] font-bold leading-tight">
            {user.name || "プロフィール未設定"}
          </span>
          <span class="mt-1 block truncate text-xs text-muted leading-tight">
            {user.username
              ? "@" + user.username
              : user.isGuest
                ? "ゲスト"
                : "初回設定をしてください"}
          </span>
        </span>
        <Icon name="chevronDown" class="size-4 text-muted" />
      {/snippet}
      {#snippet option(item)}
        <Icon
          name={item.value === "logout"
            ? "leave"
            : item.label === "マイページ"
              ? "user"
              : "settings"}
        />{item.label}
        {#if busy && item.value === "logout"}<Spinner small />{/if}
      {/snippet}
    </Popup>
    {#if message}<p
        role="alert"
        class="absolute right-0 top-full z-10 w-64 rounded-control bg-white p-3 text-sm text-danger shadow-panel"
      >
        {message}
      </p>{/if}
  </div>
{/if}
