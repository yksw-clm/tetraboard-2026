<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import type { FourShogiAction } from "@tetraboard/four-shogi/game";
  import Button from "../ui/Button.svelte";
  import { sendFunnelEvent } from "#lib/client/funnelEvents.ts";
  import FourShogiRoomBoard from "../room/FourShogiRoomBoard.svelte";
  import { fourShogiPractice } from "#lib/practice/fourShogiPracticeGame.ts";
  import {
    fourShogiTutorialSteps,
    nextTutorialStep,
    playTutorialCpuMove,
    playTutorialMove,
    restartTutorial,
    tutorialHint,
  } from "#lib/practice/fourShogiTutorial.ts";

  let {
    source,
    onExit,
    children,
  }: {
    source: "auto" | "button";
    onExit: () => void;
    children: Snippet<[{ board: Snippet; panel: Snippet }]>;
  } = $props();
  let progress = $state.raw(restartTutorial());
  let hint = $state(false);
  onMount(() => {
    if (source === "auto") {
      try {
        localStorage.setItem("tetraboard:four-shogi-tutorial:seen", "1");
      } catch {
        // 保存できなくても操作を続けます。
      }
    }
    sendFunnelEvent({ name: "tutorial_started", game: "four-shogi", source });
  });
  $effect(() => {
    const current = progress;
    if (!current.pendingCpuMoves.length) return;
    const timer = setTimeout(() => (progress = playTutorialCpuMove(current)), 600);
    return () => clearTimeout(timer);
  });
  let reported = false;
  $effect(() => {
    if (progress.complete && !reported) {
      reported = true;
      sendFunnelEvent({ name: "tutorial_completed", game: "four-shogi", source });
    }
  });
  const step = $derived(fourShogiTutorialSteps[progress.stepIndex]!);
  const exercise = $derived(step.exercises[progress.exerciseIndex]!);
  const shownExplanation = $derived(
    progress.pendingCpuMoves.length || progress.stepComplete
      ? exercise.explanation
      : progress.exerciseIndex > 0
        ? step.exercises[progress.exerciseIndex - 1]!.explanation
        : null,
  );
  const hintInfo = $derived(hint ? tutorialHint(progress) : null);
  const groups = $derived(
    hintInfo
      ? [{ label: "ヒント", squares: [hintInfo.from, hintInfo.to].filter((p) => p !== null) }]
      : progress.exerciseIndex === 0 && !progress.pendingCpuMoves.length && !progress.stepComplete
        ? step.highlights
        : [],
  );
  const colors = $derived(hintInfo ? ["#a21caf"] : ["#075fc5", "#ae3a00"]);
  const highlights = $derived(
    groups.flatMap((group, i) =>
      group.squares.map((square) => ({
        square,
        tone: hintInfo ? ("hint" as const) : i === 0 ? (0 as const) : (1 as const),
      })),
    ),
  );
  const room = $derived(
    fourShogiPractice.toRoomView(
      {
        id: "tutorial",
        game: "four-shogi",
        mode: progress.state.mode,
        humanSide: "south",
        state: progress.state,
        eliminatedHands: {},
        level: 1,
        startedAtMs: 0,
        entry: "direct",
        endReported: false,
        events: [],
      },
      { name: "あなた", avatarUrl: null },
    ),
  );
  function advance() {
    progress = nextTutorialStep(progress);
    hint = false;
  }
  function move(action: FourShogiAction) {
    const result = playTutorialMove(progress, action);
    if (!result.ok) {
      hint = true;
      return false;
    }
    hint = false;
    progress = result.progress;
    return true;
  }
</script>

{#snippet panel()}
  <section aria-label="遊び方" class="rounded-lg bg-surface p-2 text-xs sm:text-sm space-y-1">
    <h1 class="font-bold">{progress.stepIndex + 1} / {fourShogiTutorialSteps.length}　{step.title}</h1>
    <p>{step.description}</p>
    {#if !progress.stepComplete}<p>{exercise.instruction}</p>{/if}
    {#if hintInfo}<p role="status">ヒント: {hintInfo.text}</p>{/if}
    {#if shownExplanation}<p>{shownExplanation}</p>{/if}
    {#if groups.length}
      <p>{#each groups as group, i}
        <span class="mr-3"><span style:color={colors[i % colors.length]}>■</span> {group.label}</span>
      {/each}</p>
    {/if}
    <div class="flex gap-2">
      {#if progress.stepComplete && !progress.complete}
        <Button size="compact" appearance="primary" onclick={advance}>次へ</Button>
      {/if}
      <Button size="compact" onclick={onExit}>{progress.complete ? "練習対局に戻る" : "スキップ"}</Button>
    </div>
  </section>
{/snippet}
{#snippet board()}
  <FourShogiRoomBoard
    tutorial
    {room}
    viewerSide="south"
    {highlights}
    canPlay={!progress.stepComplete && !progress.pendingCpuMoves.length}
    onAction={move}
  />
{/snippet}
{@render children({ board, panel })}
