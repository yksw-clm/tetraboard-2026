<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { avatarPresets, roomNameInputSchema } from "@tetraboard/protocol";
  import type { GameId } from "@tetraboard/protocol/games";
  import { legalAcknowledgement } from "@tetraboard/protocol/legal-consent";
  import type { AppTheme } from "../../appTheme.ts";
  import { session } from "../../client/session.svelte.ts";
  import { entryProfile, matchesRoomEntrySession } from "../../client/entrySession.ts";
  import {
    defaultRoomName,
    newDraft,
    submitRoom,
    type Draft,
    type RoomEntryIntent,
  } from "../../client/roomEntry.ts";
  import { activateEntrySound, playEntrySound } from "../../client/entrySound.ts";
  import { sendFunnelEvent } from "../../client/funnelEvents.ts";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import Modal from "../ui/Modal.svelte";
  import TextField from "../ui/TextField.svelte";
  import PrivacyLinks from "../PrivacyLinks.svelte";
  import RoomSettings from "./RoomSettings.svelte";
  import RoomIdentityFields from "./RoomIdentityFields.svelte";
  let {
    game,
    intent,
    selectedRoomId,
    instanceId,
    theme,
    unavailable = false,
    initial,
    onclose,
    submit = submitRoom,
    onopen = () => sendFunnelEvent({ name: "entry_opened", intent, game }),
  }: {
    game: GameId;
    intent: RoomEntryIntent;
    selectedRoomId?: string;
    instanceId?: string;
    theme?: AppTheme;
    unavailable?: boolean;
    initial?: Draft;
    onclose: (draft: Draft) => void;
    submit?: typeof submitRoom;
    onopen?: () => void;
  } = $props();
  let draft = $state(untrack(() => (initial ? { ...initial } : newDraft())));
  let avatar = $state(avatarPresets[Math.floor(Math.random() * avatarPresets.length)]!.id);
  let busy = $state(false);
  let message = $state<string>();
  let active = false;
  let visit = 0;
  let displayed = untrack(() => session.current);
  onMount(() => {
    active = true;
    onopen();
    return () => {
      active = false;
    };
  });
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
  const blocked = $derived(
    busy ||
      unavailable ||
      session.current.status === "loading" ||
      session.current.status === "error",
  );
  const create = $derived(intent === "create");
  const title = $derived(
    create
      ? "ルームを作る"
      : selectedRoomId
        ? `ルーム ${selectedRoomId} に参加`
        : "ルーム番号で参加",
  );
  const roomName = $derived(draft.editedRoomName ?? defaultRoomName(user, draft.name));
  const parsed = $derived(roomNameInputSchema.safeParse(create ? roomName : ""));
  async function send(event: SubmitEvent) {
    event.preventDefault();
    if (blocked || !parsed.success) return;
    if (
      (displayed.status === "signed-in" || displayed.status === "signed-out") &&
      !matchesRoomEntrySession(displayed, session.current)
    ) {
      displayed = session.current;
      return;
    }
    const current = visit;
    busy = true;
    message = undefined;
    if (event.isTrusted) activateEntrySound();
    try {
      const result = await submit(
        {
          ...draft,
          intent,
          game,
          instanceId,
          roomCode: selectedRoomId ?? draft.roomCode,
          avatarPresetId: entryProfile(user) ? undefined : avatar,
          roomName: create ? (parsed.data ?? "") : undefined,
        },
        () => active && current === visit,
      );
      if (!active || current !== visit) return;
      message = result.message;
      if (result.joined) playEntrySound();
      if (result.path) window.location.assign(result.path);
    } finally {
      displayed = session.current;
      busy = false;
    }
  }
</script>

<svelte:window onpagehide={() => visit++} />

{#snippet visibility()}
  <p class="text-sm text-muted">対局の棋譜・結果は公開されます。</p>
{/snippet}
{#snippet description()}
  <p class="text-muted text-[13px] leading-[1.8]">
    {unavailable
      ? "四人将棋のオンライン対局は準備中です。入力項目は確認できますが、まだルームの作成・参加はできません。"
      : create
        ? "ルームを作って、招待URLを友達に共有しましょう。公開ルーム一覧からも参加できます。"
        : user
          ? "アカウントのプロフィールで参加します。"
          : "対局で使うニックネームを入力してください。"}
  </p>
{/snippet}
<Modal
  open
  {title}
  {theme}
  {busy}
  compactHeader={create}
  onclose={() => onclose($state.snapshot(draft))}
>
  {#if create}
    <div class="flex flex-col gap-1">{@render description()}{@render visibility()}</div>
  {:else}
    {@render description()}
  {/if}
  <form
    class={["flex flex-col gap-[22px]", create ? "mt-[22px]" : "mt-6"]}
    novalidate
    onsubmit={send}
  >
    {#if !create}{@render visibility()}{/if}
    <RoomIdentityFields bind:name={draft.name} bind:avatar {busy} />
    {#if create}
      <TextField
        label="ルーム名"
        showDescriptionOnError
        autocomplete="off"
        description="1〜20文字（URLは使えません）"
        error={parsed.error?.issues[0]?.message}
        disabled={busy}
        bind:value={() => roomName, (v) => (draft.editedRoomName = v)}
      />
      <RoomSettings bind:draft {game} {busy} />
    {:else if selectedRoomId}
      <p
        class="py-[13px] px-4 rounded-control text-muted bg-entry-room-surface text-[13px] [&_strong]:ml-3 [&_strong]:text-ink [&_strong]:text-[17px] [&_strong]:tabular-nums [&_strong]:tracking-[0.08em]"
      >
        参加するルーム <strong>{selectedRoomId}</strong>
      </p>
    {:else}
      <div class="[&_input]:tabular-nums [&_input]:tracking-[0.2em]">
        <TextField
          label="ルーム番号"
          description="友達から教えてもらった5桁の番号"
          bind:value={draft.roomCode}
          disabled={busy}
          inputmode="numeric"
          autocomplete="off"
          placeholder="12345"
        />
      </div>
    {/if}
    {#if message}<p
        role="alert"
        class="mb-0 py-[13px] px-4 border border-solid border-[#efd9d2] rounded-[11px] text-[#98472f] bg-[#fdf4f0] text-[13px] wrap-anywhere"
      >
        {message}
      </p>{/if}
    <p class="text-xs leading-relaxed text-muted">{legalAcknowledgement}</p>
    <Button
      type="submit"
      class="w-full min-h-12!"
      disabled={blocked || !parsed.success}
      pending={busy}
    >
      {unavailable ? "準備中" : create ? "ルームを作る" : "参加する"}
      {#if !unavailable}<Icon name="arrow" />{/if}
    </Button>
    <PrivacyLinks newTab />
  </form>
</Modal>
