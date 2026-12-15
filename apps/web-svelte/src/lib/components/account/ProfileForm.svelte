<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import {
    avatarPresets,
    isAvatarPresetId,
    avatarPresetUrl,
    countCharacters,
    usernameSchema,
    profileDetailsSchema,
    profileMessageSchema,
    gameCatalog,
    gameIds,
    type AccountProfile,
    type AvatarPresetId,
    type GameId,
  } from "@tetraboard/protocol";
  import { legalAcknowledgement, legalVersion } from "@tetraboard/protocol/legal-consent";
  import { gameAccentClasses } from "#lib/appTheme.ts";
  import { convertAvatar, saveProfile } from "#lib/client/profile.ts";
  import { latestSessionCheck } from "#lib/client/session.svelte.ts";
  import { replaceReactPage } from "#lib/client/reactNavigation.ts";
  import Avatar from "../ui/Avatar.svelte";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import TextField from "../ui/TextField.svelte";
  import PrivacyLinks from "../PrivacyLinks.svelte";
  import LobbyBoardPreview from "../lobby/LobbyBoardPreview.svelte";

  let {
    user,
    setup,
    onSaved,
  }: { user: AccountProfile; setup: boolean; onSaved?: (saved: AccountProfile) => void } = $props();
  // ファイル選択から戻ったときの本人再確認で編集中の入力を上書きしません。
  const initial = untrack(() => user);
  let name = $state(initial.name);
  let username = $state(initial.username ?? "");
  let profileMessage = $state(initial.profileMessage ?? "");
  let favoriteGames = $state<GameId[]>(initial.favoriteGames ?? []);
  type AvatarChange =
    | { action: "keep" | "remove" }
    | { action: "preset"; id: AvatarPresetId }
    | { action: "replace"; blob: Blob; preview: string };
  let avatar = $state.raw<AvatarChange>({ action: "keep" });
  let fileInput: HTMLInputElement;
  let processing = $state(false);
  let saving = $state(false);
  let submitted = $state(false);
  let error = $state<string>();
  let active = true;
  onDestroy(() => {
    active = false;
  });
  const busy = $derived(processing || saving);
  const nameLength = $derived(countCharacters(name.trim()));
  const nameInvalid = $derived(nameLength < 1 || nameLength > 10);
  const usernameInvalid = $derived(!usernameSchema.safeParse(username).success);
  const messageInvalid = $derived(!profileMessageSchema.safeParse(profileMessage).success);
  const image = $derived.by(() => {
    switch (avatar.action) {
      case "keep":
        return user.avatarUrl;
      case "remove":
        return isAvatarPresetId(user.avatarPresetId) ? avatarPresetUrl(user.avatarPresetId) : null;
      case "preset":
        return avatarPresetUrl(avatar.id);
      case "replace":
        return avatar.preview;
    }
  });
  const selectedPreset = $derived(avatarPresets.find((p) => avatarPresetUrl(p.id) === image));
  $effect(() => {
    if (avatar.action !== "replace") return;
    const url = avatar.preview;
    return () => URL.revokeObjectURL(url);
  });
  async function selectImage(file: File) {
    if (busy) return;
    processing = true;
    error = undefined;
    try {
      const blob = await convertAvatar(file);
      if (active) avatar = { action: "replace", blob, preview: URL.createObjectURL(blob) };
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "画像を読み込めませんでした。";
    } finally {
      processing = false;
      if (active) fileInput.value = "";
    }
  }
  function toggleFavorite(game: GameId) {
    if (favoriteGames.includes(game)) favoriteGames = favoriteGames.filter((id) => id !== game);
    else if (favoriteGames.length < 3)
      favoriteGames = gameIds.filter((id) => game === id || favoriteGames.includes(id));
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    submitted = true;
    error = undefined;
    const details = profileDetailsSchema.safeParse({ profileMessage, favoriteGames });
    if (nameInvalid || usernameInvalid || !details.success) return;
    saving = true;
    try {
      const check = latestSessionCheck();
      if (check?.pending && !(await check.promise)) return;
      if (!active) return;
      const data = new FormData();
      if (setup) data.set("consentVersion", legalVersion);
      data.set("name", name);
      data.set("username", username);
      data.set("avatarAction", avatar.action);
      data.set("profileMessage", details.data.profileMessage);
      data.set("favoriteGames", JSON.stringify(details.data.favoriteGames));
      if (avatar.action === "preset") data.set("avatarPresetId", avatar.id);
      if (avatar.action === "replace") data.set("avatar", avatar.blob, "avatar.webp");
      const saved = await saveProfile(setup, data);
      if (!active) return;
      if (setup) replaceReactPage("/account", {});
      else onSaved?.(saved);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "保存できませんでした。";
    } finally {
      saving = false;
    }
  }
</script>

<form onsubmit={submit} novalidate class="flex flex-col gap-6">
  <div class="flex flex-col items-center gap-3">
    <div class="relative size-24">
      <Avatar src={image} label="アイコンのプレビュー" class="size-24 [&_svg]:size-10" />
      <Button
        appearance="quiet"
        label="アイコン画像を選択"
        disabled={busy}
        class="absolute! left-1/2 top-1/2 size-11 min-h-11! -translate-x-1/2 -translate-y-1/2 rounded-full! border-0! bg-black/50! p-0! text-white! enabled:hover:bg-black/65! enabled:hover:text-white!"
        onclick={() => fileInput.click()}
      >
        <Icon name="camera" class="size-6" />
      </Button>
    </div>
    <fieldset class="flex max-w-full flex-col items-center gap-2" disabled={busy}>
      <legend class="mb-2 text-center text-sm">プリセットから選ぶ</legend>
      <div class="flex flex-wrap justify-center gap-2">
        {#each avatarPresets as preset (preset.id)}
          <Button
            appearance="quiet"
            label={preset.name}
            pressed={selectedPreset?.id === preset.id}
            disabled={busy}
            onclick={() => {
              avatar = { action: "preset", id: preset.id };
              error = undefined;
            }}
            class="relative size-14 min-h-14! rounded-full! p-1! aria-pressed:border-2 aria-pressed:border-brand"
          >
            <Avatar src={avatarPresetUrl(preset.id)} class="size-11" />
            {#if selectedPreset?.id === preset.id}
              <span
                aria-hidden="true"
                class="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-brand text-xs text-white"
              >
                ✓
              </span>
            {/if}
          </Button>
        {/each}
      </div>
    </fieldset>
    <p class="text-center text-xs text-muted">アイコンの変更はプロフィールの保存で反映されます。</p>
    {#if image && !selectedPreset}
      <Button
        appearance="quiet"
        size="compact"
        disabled={busy}
        onclick={() => (avatar = { action: "remove" })}
      >
        アップロード画像を削除
      </Button>
    {/if}
    <input
      bind:this={fileInput}
      type="file"
      class="sr-only"
      tabindex="-1"
      aria-label="アイコン画像"
      accept="image/jpeg,image/png,image/webp"
      disabled={busy}
      onchange={(event) => {
        const file = event.currentTarget.files?.[0];
        if (file) void selectImage(file);
      }}
    />
    <p class="text-center text-xs text-muted">
      JPEG・PNG・WebP、5MB以下。中央を正方形に切り抜きます。<br
      />変更・削除はプロフィールの保存で反映されます。
    </p>
    {#if processing}<p role="status" class="text-sm text-muted">画像を読み込んでいます…</p>{/if}
  </div>
  <TextField
    label="名前"
    name="name"
    bind:value={name}
    autocomplete="nickname"
    disabled={busy}
    description="1〜10文字。前後の空白は除きます。"
    showDescriptionOnError
    error={submitted && nameInvalid ? "名前は1〜10文字で入力してください。" : undefined}
  />
  <TextField
    label="ID（@ID）"
    name="username"
    bind:value={username}
    autocomplete="username"
    autocapitalize="none"
    spellcheck={false}
    disabled={busy}
    description="英数字・_の3〜20文字。大文字は小文字になり、@を付けて表示します。他の人と同じIDは使えません。"
    showDescriptionOnError
    error={submitted && usernameInvalid
      ? "IDは英数字・_の3〜20文字で入力してください。"
      : undefined}
  />
  <TextField
    label="ひとこと（任意）"
    name="profileMessage"
    bind:value={profileMessage}
    disabled={busy}
    placeholder="よろしくお願いします！"
    showDescriptionOnError
    error={submitted && messageInvalid
      ? "ひとことは改行なしの30文字以内で入力してください。"
      : undefined}
  >
    {#snippet description()}
      プロフィールカードに公開されます。改行なし・30文字以内。
      <span class="mt-1 block tabular-nums">{countCharacters(profileMessage.trim())} / 30文字</span>
    {/snippet}
  </TextField>
  <fieldset disabled={busy} class="flex min-w-0 flex-col gap-2">
    <legend class="mb-2 text-[13px] font-semibold">お気に入りゲーム（任意）</legend>
    <div
      aria-label="お気に入りゲームの選択"
      role="group"
      class="grid grid-cols-2 gap-2 [@media(max-width:359px)]:grid-cols-1"
    >
      {#each gameIds as game}
        {@const selected = favoriteGames.includes(game)}
        <Button
          appearance="secondary"
          size="compact"
          pressed={selected}
          disabled={busy || (!selected && favoriteGames.length >= 3)}
          onclick={() => toggleFavorite(game)}
          class="{gameAccentClasses[
            game
          ]} min-h-12! w-full min-w-0 justify-start! gap-1.5! border-2! border-transparent! bg-[color-mix(in_srgb,var(--game-accent)_8%,white)]! px-2! text-[var(--game-accent)]! shadow-none! aria-pressed:border-[var(--game-accent)]! enabled:hover:border-[var(--game-accent)]! enabled:hover:bg-[color-mix(in_srgb,var(--game-accent)_12%,white)]! disabled:opacity-75!"
        >
          <LobbyBoardPreview {game} compact class="w-6! rotate-0! shadow-none!" />
          <span class="min-w-0 flex-1 whitespace-normal text-left">{gameCatalog[game].name}</span>
          {#if selected}<Icon name="check" class="size-3.5 shrink-0" />{:else}<span
              aria-hidden="true"
              class="size-3.5 shrink-0"
            ></span>{/if}
        </Button>
      {/each}
    </div>
    <p class="text-xs text-muted">3つまで選べます。プロフィールカードに公開されます。</p>
  </fieldset>
  {#if setup}<p class="text-xs leading-relaxed text-muted">{legalAcknowledgement}</p>{/if}
  {#if error}<p role="alert" class="text-sm text-danger">{error}</p>{/if}
  <Button type="submit" disabled={busy} pending={saving} class={setup ? undefined : "self-end"}>
    {setup ? "プロフィールを作成" : "保存"}
  </Button>
  {#if setup}<PrivacyLinks newTab />{/if}
</form>
