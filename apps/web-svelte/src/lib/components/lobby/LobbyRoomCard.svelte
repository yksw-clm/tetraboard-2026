<script lang="ts">
  import { goto } from "$app/navigation";
  import type { LobbyRoomCard } from "@tetraboard/protocol/general-lobby";
  import { cpuDisplayName } from "@tetraboard/protocol";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { roomCardHostLabel, roomCardMatchTitle } from "./roomCardNames.ts";
  import { roomAction } from "./roomAction.ts";
  import LobbyBoardPreview from "./LobbyBoardPreview.svelte";
  import PlayerProfileTrigger from "../players/PlayerProfileTrigger.svelte";
  import PlayerAvatar from "../players/PlayerAvatar.svelte";
  import Icon from "../ui/Icon.svelte";
  import Button from "../ui/Button.svelte";
  import MatchKindBadge from "../ui/MatchKindBadge.svelte";

  let {
    room,
    onJoin,
    watchOnly = false,
    gameLink = true,
  }: {
    watchOnly?: boolean;
    gameLink?: boolean;
    room: LobbyRoomCard;
    onJoin?: (room: LobbyRoomCard) => void;
  } = $props();
  const host = $derived(roomCardHostLabel(room.hostName));
  const title = $derived(roomCardMatchTitle(room.matchKind, room.matchSequence) ?? room.roomName);
  const hostPlayerId = $derived(
    room.matchKind === "normal" && room.profileTarget?.source === "room"
      ? room.profileTarget.playerId
      : undefined,
  );
  const participants = $derived(room.participants);
  const status = $derived(
    room.status === "playing" ? "対局中" : room.openSeats > 0 ? "募集中" : "満員",
  );
  const destination = $derived(roomAction(room, "join"));
  function duration(ms: number) {
    const seconds = Math.floor(ms / 1000);
    return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  }
</script>

<div
  class="card card--default border border-solid border-line bg-white text-ink shadow-panel h-full gap-3 rounded-[18px] px-4 py-3.5"
>
  <div class="flex min-w-0 items-start gap-3">
    <div class="flex h-12 w-12 shrink-0 items-center justify-center">
      <LobbyBoardPreview game={room.game} compact class="!w-11 !rotate-0 !shadow-none" />
    </div>
    <div class="min-w-0 flex-1">
      <div
        class="mb-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-muted"
      >
        <span>
          {#if gameLink}<a
              href={gameCatalog[room.game].lobbyPath}
              class="text-inherit no-underline hover:underline"
            >
              {gameCatalog[room.game].name}
            </a>
          {:else}{gameCatalog[room.game].name}{/if}
          {room.mode ? `・${room.mode === "singles" ? "シングルス" : "ダブルス"}` : ""}
        </span>
        <MatchKindBadge kind={room.matchKind} />
        <span class="inline-flex items-center gap-1 whitespace-nowrap font-normal tabular-nums">
          <Icon name="clock" class="size-3.5" />
          {duration(room.timeControl.mainTimeMs)} / {duration(room.timeControl.byoyomiMs)}
        </span>
      </div>
      <strong class="block text-[15px] leading-6 wrap-anywhere">
        {#if title != null}{title}{:else}<PlayerProfileTrigger
            target={room.hostName === null ? null : room.profileTarget}
            game={room.game}
            mode={room.mode ?? "singles"}
            label={host}
          >
            {host}
          </PlayerProfileTrigger>の部屋{/if}
      </strong>
    </div>
    <div class="flex shrink-0 flex-col items-end gap-1 text-[11px] font-bold">
      <span class="rounded-full bg-surface-hover px-2 py-0.5 text-muted tabular-nums">
        #{room.id}
      </span>
      <span
        class={`rounded-full px-2 py-0.5 ${room.status === "playing" ? "bg-[#edf3fb] text-[#456a9c]" : room.openSeats > 0 ? "bg-primary/10 text-ink" : "bg-surface-hover text-muted"}`}
      >
        {status}
      </span>
    </div>
  </div>
  <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
    <div class="flex items-center gap-2">
      <span
        role="group"
        aria-label={`人間${room.humanCount}人、CPU${room.cpuCount}人、空席${room.capacity - participants.length}席`}
        class="inline-flex items-center gap-1"
      >
        {#each participants as appearance, index}
          {@const cpuName = appearance.kind === "cpu" ? cpuDisplayName(appearance) : undefined}
          {@const target = appearance.kind === "human" ? appearance.profileTarget : undefined}
          {@const isHost = target != null && target.playerId === hostPlayerId}
          <PlayerProfileTrigger
            {target}
            localProfile={appearance.kind === "cpu" ? appearance : undefined}
            game={room.game}
            mode={room.mode ?? "singles"}
            class={isHost ? "relative" : undefined}
            label={appearance.kind === "cpu"
              ? cpuName
                ? cpuName + " CPU"
                : `CPU Lv${appearance.level}`
              : `ルーム${room.id}の参加者${index + 1}${isHost ? "（ホスト）" : ""}`}
          >
            <PlayerAvatar {appearance} {target} class="size-7 [&_svg]:size-4" />
            {#if isHost}<Icon
                name="crown"
                class="pointer-events-none absolute top-0 right-0 size-3.5 rounded-full bg-white p-px text-[#b58a28]"
              />{/if}
          </PlayerProfileTrigger>
        {/each}
        {#each Array(Math.max(0, room.capacity - participants.length)) as _}
          <span
            aria-hidden="true"
            class="size-7 rounded-full border border-dashed border-line bg-surface-muted"
          ></span>
        {/each}
      </span>
      <span class="text-xs font-semibold text-muted tabular-nums">
        {room.humanCount + room.cpuCount} / {room.capacity}
      </span>
    </div>
    <div class="ml-auto flex items-center gap-2">
      <Button
        size="compact"
        appearance="secondary"
        class="min-h-11! px-3! text-xs"
        label={`ルーム ${room.id} を観戦`}
        href={watchOnly ? roomAction(room, "watch")! : undefined}
        onclick={watchOnly ? undefined : () => goto(roomAction(room, "watch")!)}
      >
        <Icon name="eye" class="size-4" />観戦
      </Button>
      {#if !watchOnly && destination}
        <Button
          size="compact"
          appearance="primary"
          class="min-h-11! px-3! text-xs"
          href={destination}
        >
          {room.matchmaking ? "マッチングへ" : "大会へ"}
        </Button>
      {:else if !watchOnly}
        <Button
          size="compact"
          class="min-h-11! px-3! text-xs"
          disabled={room.status !== "waiting" || room.openSeats === 0}
          label={`ルーム ${room.id} に参加`}
          onclick={() => onJoin?.(room)}
        >
          <Icon name="join" class="size-4" />参加する
        </Button>
      {/if}
    </div>
  </div>
</div>
