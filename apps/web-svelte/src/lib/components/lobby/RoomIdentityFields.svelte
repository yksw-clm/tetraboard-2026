<script lang="ts">
  import { tick } from "svelte";
  import { avatarPresets, avatarPresetUrl, type AvatarPresetId } from "@tetraboard/protocol";
  import { session, loadSession } from "../../client/session.svelte.ts";
  import { loginProviders } from "../../client/socialProviders.ts";
  import { entryProfile } from "../../client/entrySession.ts";
  import { ownFrame } from "../../client/headerData.ts";
  import Avatar from "../ui/Avatar.svelte";
  import Button from "../ui/Button.svelte";
  import TextField from "../ui/TextField.svelte";
  import Icon from "../ui/Icon.svelte";
  import Tooltip from "../ui/Tooltip.svelte";
  let {
    name = $bindable(),
    avatar = $bindable(),
    busy,
  }: { name: string; avatar?: AvatarPresetId; busy: boolean } = $props();
  let announcement = $state("");
  let retrying = $state(false);
  const profile = $derived(
    session.current.status === "signed-in" ? entryProfile(session.current.user) : null,
  );
  const preset = $derived(avatarPresets.find((p) => p.id === avatar)!);
  function shuffle() {
    const candidates = avatarPresets.filter((p) => p.id !== avatar);
    avatar = candidates[Math.floor(Math.random() * candidates.length)]!.id;
    announcement = preset.name + "に変更しました。";
  }
</script>

{#if session.current.status === "loading"}
  <p role="status" class="text-muted text-sm">ログイン状態を確認しています…</p>
{:else if session.current.status === "error"}
  <div class="flex flex-col gap-2">
    <p role="alert" class="text-danger text-sm">
      ログイン状態を確認できません。再試行してください。
    </p>
    <Button
      appearance="secondary"
      size="compact"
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
  </div>
{:else if profile}
  <div class="flex items-center gap-3 min-w-0" role="group" aria-label="参加するアカウント">
    <Avatar
      src={profile.avatarUrl}
      label={profile.name}
      frame={$ownFrame?.enabled && $ownFrame.available && $ownFrame.viewerRef === profile.viewerRef
        ? "gold"
        : undefined}
    />
    <div class="min-w-0">
      <strong class="block wrap-anywhere">{profile.name}</strong>
      <p class="text-muted text-xs">
        {profile.isGuest ? "ゲスト" : "このアカウントで参加します。"}
      </p>
    </div>
  </div>
{:else}
  <div class="flex flex-col gap-3">
    <div class="flex min-w-0 items-center gap-3">
      {#if avatar}<div class="relative shrink-0 pr-2 pb-2">
          <Avatar src={avatarPresetUrl(avatar)} label={preset.name} size={56} />
          <div class="absolute -right-1 -bottom-1">
            <Tooltip label="アイコンをランダムに変更">
              {#snippet children(id)}
                <Button
                  appearance="quiet"
                  describedBy={id}
                  label="アイコンをランダムに変更"
                  disabled={busy}
                  class="size-11 min-h-11 rounded-full! p-0!"
                  onclick={shuffle}
                >
                  <span
                    class="grid size-7 place-items-center rounded-full border border-solid border-line bg-white shadow-panel"
                  >
                    <Icon name="shuffle" class="size-4" />
                  </span>
                </Button>
              {/snippet}
            </Tooltip>
          </div>
        </div>
      {/if}
      <div
        class="flex-1 min-w-0"
        {@attach (node) => {
          // Modal がダイアログを開いて初期フォーカスを移すまで待ちます。
          void tick().then(() => {
            if (node.closest("dialog[open]")) node.querySelector("input")?.focus();
          });
        }}
      >
        <TextField
          bind:value={name}
          label="ニックネーム"
          description="1〜10文字"
          disabled={busy}
          autocomplete="nickname"
          placeholder="例：てとら"
        />
      </div>
    </div>
    {#if avatar}<p class="text-xs text-muted">アイコンは後からマイページで変更できます。</p>{/if}
    <span role="status" aria-live="polite" class="sr-only">{announcement}</span>
    <p class="text-xs text-muted">
      ゲストの名前と記録はこのブラウザで使えます。Cookieを削除すると復旧できません。Google{$loginProviders.includes(
        "twitter",
      )
        ? "・X"
        : ""}・Discordに連携すると別端末でも使えます。
    </p>
  </div>
{/if}
