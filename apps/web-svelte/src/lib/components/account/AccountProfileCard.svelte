<script lang="ts">
  import { onMount } from "svelte";
  import {
    getPlayerTournamentWinsContract as wins,
    type AccountProfile,
    type GameId,
    type SupporterBadgeVisibility,
  } from "@tetraboard/protocol";
  import { ownFrame } from "../../client/headerData.ts";
  import { loadSession } from "../../client/session.svelte.ts";
  import { gameThemes } from "../../appTheme.ts";
  import { watchDecorations } from "../players/publicDecorations.ts";
  import ChampionTitle from "../players/ChampionTitle.svelte";
  import ProfileDetails from "../players/ProfileDetails.svelte";
  import Card from "../ui/Card.svelte";
  import Avatar from "../ui/Avatar.svelte";
  import Button from "../ui/Button.svelte";
  import Modal from "../ui/Modal.svelte";
  import { watchSupporter, type Checkout, type SupporterView } from "./supporter.ts";
  import SupporterStatus from "./SupporterStatus.svelte";
  import BadgeVisibility from "./BadgeVisibility.svelte";
  let {
    profile,
    viewer,
    game,
    onsave,
    checkout,
  }: {
    profile: AccountProfile;
    viewer?: string;
    game: GameId;
    onsave: (saved: AccountProfile) => void;
    checkout?: Checkout;
  } = $props();
  let mobile = $state(false);
  onMount(() => {
    const media = window.matchMedia("(max-width: 650px)");
    const sync = () => (mobile = media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  });
  let editing = $state(false);
  let busy = $state(false);
  let notice = $state(false);
  let count = $state<number | null>(0);
  let attempt = $state(0);
  const id = $derived(profile.profileId);
  const registered = $derived(!profile.isGuest);
  const frame = $derived(
    registered &&
      viewer &&
      $ownFrame?.viewerRef === viewer &&
      $ownFrame.available &&
      $ownFrame.enabled
      ? "gold"
      : undefined,
  );
  let src = $state<string>();
  let reserve = $state(false);
  let headerRevision = $state(0);
  let watcher = $state.raw<ReturnType<typeof watchDecorations>>();
  let badge = $state.raw<SupporterBadgeVisibility | null>(null);
  let support = $state.raw<SupporterView>({ offer: null, membership: null });
  let check = $state(0);
  $effect(() => {
    void check;
    support = { offer: null, membership: null };
    if (registered && !viewer) return;
    return watchSupporter(viewer, checkout, (value) => (support = value));
  });
  $effect(() => {
    if (!id || !viewer || !registered) return;
    void headerRevision;
    const current = watchDecorations(id, "/account", (url, placeholder) => {
      src = url;
      reserve = placeholder;
    });
    watcher = current;
    return () => current.stop();
  });
  function missing() {
    void loadSession(fetch, true);
  }
  $effect(() => {
    void attempt;
    const profileId = id;
    if (!profileId) return;
    count = 0;
    const controller = new AbortController();
    void fetch("/api" + wins.path.replace(":profileId", profileId), {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 404 && !controller.signal.aborted) missing();
        if (!response.ok) throw new Error();
        const data = wins.countResponse.parse(await response.json());
        if (!controller.signal.aborted) count = data.profileId === profileId ? data.count : null;
      })
      .catch(() => {
        if (!controller.signal.aborted) count = null;
      });
    return () => controller.abort();
  });
</script>

{#snippet edit()}
  <Button
    appearance="secondary"
    class={mobile ? "self-end" : "col-start-3 row-start-1 self-start"}
    onclick={() => {
      notice = false;
      editing = true;
    }}
  >
    プロフィールを編集
  </Button>
{/snippet}
<SupporterStatus view={support} retry={() => check++} />
<Card wrapContent={false}>
  {#if src}
    <img
      class="aspect-[4/1] w-full rounded-lg h-auto object-cover"
      {src}
      width="1200"
      height="300"
      alt="プロフィールのヘッダー画像"
      onload={() => watcher?.loaded()}
      onerror={() => watcher?.failed()}
      draggable="false"
    />
  {:else if reserve}<div
      class="aspect-[4/1] w-full rounded-lg bg-surface-muted"
      aria-hidden="true"
    ></div>{/if}
  <div
    class="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-x-4 [@media(max-width:650px)]:grid-cols-[64px_minmax(0,1fr)]"
  >
    <Avatar
      {frame}
      src={profile.avatarUrl}
      label="プロフィールアイコン"
      class="col-start-1 row-start-1 size-16 [&_svg]:size-7"
    />
    <div class="col-start-2 row-start-1 min-w-0">
      <h1 class="text-xl font-bold wrap-anywhere">{profile.name}</h1>
      <p class="mt-1 text-sm text-muted wrap-anywhere">
        {profile.username ? "@" + profile.username : ""}{#if profile.isGuest}<span class="ml-2">
            ゲスト
          </span>{/if}
      </p>
    </div>
    {#if !mobile}{@render edit()}{/if}
  </div>
  {#if id}<ChampionTitle
      profileId={id}
      {count}
      onretry={() => attempt++}
      onmissing={missing}
    />{/if}
  {#if registered}<ProfileDetails
      {profile}
      months={viewer ? badge?.supporterBadgeMonths : null}
    />{/if}
  {#if mobile}{@render edit()}{/if}
  {#if notice}<p role="status" class="text-sm text-brand">プロフィールを保存しました。</p>{/if}
  {#if profile.isGuest}{#await import("./GuestAccountControls.svelte") then controls}<controls.default
      />{/await}{/if}
</Card>
{#if registered}<Button
    href="/account/settings"
    reload={false}
    class="self-start [@media(min-width:768px)]:hidden"
  >
    アカウント設定
  </Button>{/if}
<SupporterStatus view={support} />
{#if registered && id && viewer}<BadgeVisibility {viewer} bind:badge />{/if}
{#if editing}
  <Modal title="プロフィールを編集" bind:open={editing} theme={gameThemes[game]} {busy}>
    {#await import("./ProfileForm.svelte") then form}
      <form.default
        user={profile}
        setup={false}
        {viewer}
        {src}
        onHeaderChange={() => headerRevision++}
        {frame}
        theme={gameThemes[game]}
        onBusyChange={(value) => (busy = value)}
        onSaved={(saved) => {
          busy = false;
          onsave(saved);
          editing = false;
          notice = true;
        }}
        onLinkedSave={onsave}
      />
    {/await}
  </Modal>
{/if}
