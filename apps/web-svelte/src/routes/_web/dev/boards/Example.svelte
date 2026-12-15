<script lang="ts">
  import { promotionContainer } from "#lib/board/shogi/context.ts";
  import { onMount, setContext, tick, untrack } from "svelte";
  import type { Side, FourShogiAction } from "@tetraboard/shogi-ui/types";
  import type { ShogiAppearanceId } from "@tetraboard/shogi-ui/presentation";
  import FourShogiBoardLayout from "#lib/board/shogi/FourShogiBoardLayout.svelte";
  import ShogiAppearanceProvider from "#lib/board/shogi/ShogiAppearanceProvider.svelte";
  import PlayerCard from "#lib/components/ui/PlayerCard.svelte";
  import Button from "#lib/components/ui/Button.svelte";
  import { availability, examplePosition, play, type Scene } from "./positions.ts";
  let {
    standard,
    title,
    scene = "initial",
    viewerSide = "south",
    selected = "classic",
  }: {
    standard: boolean;
    title: string;
    scene?: Scene;
    viewerSide?: Side;
    selected?: ShogiAppearanceId;
  } = $props();
  let game = $state.raw(untrack(() => examplePosition(standard, scene)));
  let generation = $state(0);
  let board = $state<HTMLDivElement>();
  let container: HTMLDivElement;
  if (untrack(() => scene === "promotion")) setContext(promotionContainer, () => container);
  const actions = $derived(availability(game));
  function onAction(action: FourShogiAction) {
    const result = play(game, action);
    if (!result?.ok) return false;
    game = result.state;
  }
  async function reset() {
    generation++;
    game = examplePosition(standard, scene);
    await showScene();
  }
  async function showScene() {
    await tick();
    if (scene === "selected" || scene === "promotion") {
      board
        ?.querySelector<HTMLButtonElement>(
          scene === "selected" ? '[data-square="E7"]' : '[data-square="E4"]',
        )
        ?.click();
    }
    if (scene === "promotion") {
      await tick();
      board?.querySelector<HTMLButtonElement>('[data-square="E3"]')?.click();
    }
  }
  onMount(() => {
    void showScene();
  });
</script>

{#snippet south()}<PlayerCard
    name={standard ? "先手" : "南"}
    current={game.turn === "south"}
  />{/snippet}
{#snippet north()}<PlayerCard
    name={standard ? "後手" : "北"}
    current={game.turn === "north"}
  />{/snippet}
{#snippet west()}<PlayerCard name="西" current={game.turn === "west"} />{/snippet}
{#snippet east()}<PlayerCard name="東" current={game.turn === "east"} />{/snippet}
<div>
  <div class="flex items-center justify-between gap-2">
    <h3>{title}</h3>
    <Button appearance="quiet" size="compact" onclick={reset}>最初に戻す</Button>
  </div>
  <div
    bind:this={container}
    class="relative h-[min(660px,calc(100vw_+_160px))] [container-type:size]"
  >
    <ShogiAppearanceProvider {standard} {selected}>
      <FourShogiBoardLayout
        bind:boardRef={board}
        {standard}
        {game}
        {viewerSide}
        interactionSide={game.turn ?? viewerSide}
        canPlay
        {...actions}
        revision={`${generation}:${game.moveNumber}`}
        motion={{ scope: String(generation), moveNumber: game.moveNumber }}
        playerCards={{ south, north, west, east }}
        {onAction}
      />
    </ShogiAppearanceProvider>
  </div>
</div>
