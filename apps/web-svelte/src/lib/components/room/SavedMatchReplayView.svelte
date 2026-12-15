<script lang="ts">
  import { page } from "$app/state";
  import { followWithState } from "#lib/client/linkState.ts";
  import { untrack } from "svelte";
  import { gameCatalog, gameNameWithAlias } from "@tetraboard/protocol/games";
  import type { ReplayData } from "#lib/replay/frames.ts";
  import { initialReplayIndex } from "#lib/replay/initialReplayIndex.ts";
  import type { QuarterTurn } from "#lib/board/rotation.ts";
  import { appThemeClasses, gameThemes } from "#lib/appTheme.ts";

  import { provideBoardAppearance } from "./boardAppearance.svelte.ts";
  import { provideProfiles } from "../players/profiles.svelte.ts";
  import Button from "../ui/Button.svelte";
  import Modal from "../ui/Modal.svelte";
  import Card from "../ui/Card.svelte";
  import RoomLayout from "./RoomLayout.svelte";
  import ReplayBoard from "./ReplayBoard.svelte";
  import RoomInfo from "./RoomInfo.svelte";
  import RoomStatusCard from "./RoomStatusCard.svelte";
  import ReplayCard from "./ReplayCard.svelte";
  import ViewerControls from "./ViewerControls.svelte";
  import { matchResult } from "./gameResult.ts";
  import GameResult from "./GameResult.svelte";
  import { shogiKnockoutTargets } from "./shogiKnockoutTargets.ts";

  let { data, position }: { data: ReplayData; position: string | null } = $props();

  provideProfiles();
  provideBoardAppearance(untrack(() => data.game));
  const match = $derived(data.match);
  const game = $derived(data.game);
  const theme = $derived(gameThemes[game]);
  const catalog = $derived(gameCatalog[game]);
  let index = $state(untrack(() => initialReplayIndex(position, data.frames.length)));
  let rotation = $state<QuarterTurn>(0);
  let results = $state(false);
  function rotate() {
    rotation = ((rotation + (catalog.hasModes ? 1 : 2)) % 4) as QuarterTurn;
  }
</script>

{#snippet gameTitle()}{gameNameWithAlias(game)}{/snippet}

<main
  class={[
    "app-theme room-background flex flex-col h-dvh overflow-hidden text-ink text-sm leading-normal",
    appThemeClasses[theme],
  ]}
>
  <section
    aria-label={match.selfPlayerId ? "棋譜の操作" : "このゲームを遊ぶ"}
    class="flex w-full shrink-0 flex-wrap items-center justify-end gap-2 border-b border-solid border-line bg-surface-muted px-3 py-1.5"
  >
    {#if !match.selfPlayerId}
      <p class="min-w-32 flex-1 text-xs">
        {@render gameTitle()}は登録なしで、ブラウザからすぐ遊べます。
      </p>
      <Button size="compact" appearance="primary" href={catalog.lobbyPath}>
        {catalog.name}を遊ぶ
      </Button>
    {/if}
    <Button size="compact" href="/games/{game}/posts?match={match.id}&position={index}">
      この局面で投稿する
    </Button>
  </section>
  <RoomLayout statusBelowBoard showChatTab={false}>
    {#snippet board()}<ReplayBoard {data} {index} {rotation} />{/snippet}
    {#snippet info()}
      <RoomInfo roomId={match.roomId} settings={match.settings}>
        <Button
          block
          size="compact"
          href={match.selfPlayerId ? "/account" : catalog.lobbyPath}
          onclick={match.selfPlayerId
            ? (event) => followWithState(event, "/account", page.state)
            : undefined}
        >
          {match.selfPlayerId ? "マイページへ戻る" : "ロビーへ戻る"}
        </Button>
      </RoomInfo>
    {/snippet}
    {#snippet status(desktop)}
      <RoomStatusCard>
        {#if !desktop}<div class="min-w-0 flex-1">
            <ReplayCard frames={data.frames} bind:index />
          </div>{/if}
        <Button
          size="compact"
          appearance="secondary"
          class="h-[38px]! [@media(max-width:767px)]:min-w-16 [@media(min-width:1280px)]:min-w-16"
          onclick={() => (results = true)}
        >
          結果
        </Button>
        <ViewerControls
          label="棋譜閲覧中"
          hideLabelOnMobile
          onRotate={rotate}
          rotationDegrees={catalog.hasModes ? 90 : 180}
          matchKind={match.matchKind ?? "unknown"}
        />
      </RoomStatusCard>
    {/snippet}
    {#snippet replay()}<ReplayCard frames={data.frames} bind:index footer />{/snippet}
    {#snippet chat()}<Card class="h-full" wrapContent={false}>
        <h2 class="text-sm font-bold">チャット</h2>
        <p class="text-muted text-xs">棋譜閲覧ではチャットを利用できません。</p>
      </Card>{/snippet}
  </RoomLayout>
  {#if results}
    <Modal compact open title="対局結果" {theme} onclose={() => (results = false)}>
      <GameResult
        {...matchResult(
          match,
          data.game === "four-shogi" ? shogiKnockoutTargets(data.frames) : undefined,
        )}
      />
    </Modal>
  {/if}
</main>
