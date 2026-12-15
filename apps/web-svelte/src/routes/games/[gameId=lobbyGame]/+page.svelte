<script lang="ts">
  import { onMount } from "svelte";
  import { tournamentListPath } from "@tetraboard/protocol/tournament-pages";
  import { followWithState } from "#lib/client/linkState.ts";
  import { gameCatalog, fourShogiRulesPath } from "@tetraboard/protocol/games";
  import {
    renderBreadcrumbJsonLd,
    renderBreadcrumbWithFaqJsonLd,
  } from "@tetraboard/protocol/structured-data";
  import Seo from "#lib/components/Seo.svelte";
  import PrivacyLinks from "#lib/components/PrivacyLinks.svelte";
  import LobbyBoardPreview from "#lib/components/lobby/LobbyBoardPreview.svelte";
  import { appThemeClasses, gameThemes } from "#lib/appTheme.ts";
  import { loadGameLobby } from "./loadGameLobby.ts";
  import type { PageProps } from "./$types";

  const fourShogiLinks = [
    [fourShogiRulesPath, "ルールを詳しく見る"],
    [tournamentListPath, "大会の日程と結果"],
  ] as const;
  let { data }: PageProps = $props();
  const { game, content, questions, origin, indexable } = $derived(data);
  const inviteTwoPlayers = $derived(game === "shogi" || game === "gomoku");
  const { name, lobbyPath, capacity, hasModes } = $derived(gameCatalog[game]);
  const friend = $derived(capacity === 2 ? "友達" : "友人");
  let Lobby = $state<Awaited<ReturnType<typeof loadGameLobby>>>();
  let failed = $state(false);
  let reloadHref = $state<string>();
  onMount(async () => {
    reloadHref = window.location.href;
    try {
      Lobby = await loadGameLobby();
    } catch {
      failed = true;
    }
  });
</script>

<Seo {origin} {indexable} {game} path={lobbyPath} {...content} />
<svelte:head>
  {@html questions
    ? renderBreadcrumbWithFaqJsonLd(origin + "/", { name, url: origin + lobbyPath }, questions)
    : renderBreadcrumbJsonLd(origin + "/", { name, url: origin + lobbyPath })}
</svelte:head>

{#snippet introduction()}
  <section
    aria-label="{name}の紹介"
    class="rounded-lg border border-solid border-lobby-footer-line p-5 leading-relaxed {questions
      ? 'bg-white'
      : ''}"
  >
    <h2 class="text-xl font-bold">{content.introductionHeading ?? "ゲーム概要"}</h2>
    <p class="mt-3">{content.overview}</p>
    {#if questions}
      <h2 class="mt-5 text-xl font-bold">ひとりでCPUと遊ぶ</h2>
      <p class="mt-3">
        アプリのインストールやユーザー登録なしで練習できます。練習対局は記録されません。
      </p>
      <ol class="mt-3 list-decimal space-y-2 pl-5">
        <li>ロビー上部の「CPUと遊ぶ」を押します。</li>
        <li>{hasModes ? "シングルスかダブルスを選び、" : ""}CPUレベルを選びます。</li>
        <li>「対局を始める」を押すと、CPU{capacity - 1}人との練習対局が始まります。</li>
      </ol>
      <h2 class="mt-5 text-xl font-bold">
        {inviteTwoPlayers ? `二人用の${name}をWebで遊ぶには` : `${friend}とオンラインで遊ぶ`}
      </h2>
      <ol class="mt-3 list-decimal space-y-2 pl-5">
        <li>ロビー上部の「公開ルームを作る」から部屋を作成します。</li>
        {#if inviteTwoPlayers}
          <li>部屋の招待URLを友達に送り、友達がWebブラウザで開いて参加します。</li>
        {:else}
          <li>部屋の招待URLを{friend}へ共有し、それぞれの端末から参加してもらいます。</li>
          <li>人数が足りなければ、ホストがCPUを追加して、人間とCPUで{capacity}席を埋めます。</li>
        {/if}
        <li>人間全員が「準備完了」にし、ホストが「対局開始」を押します。</li>
      </ol>
      <p class="mt-3">
        招待URLを共有した部屋も公開ルーム一覧に掲載され、他の人が参加・観戦できます。全員が準備完了になっても、自動では始まりません。{#if inviteTwoPlayers}公開ルームでひとりで遊ぶ場合は、ホストがCPUを追加できます。{/if}
      </p>
    {:else}
      <h2 class="mt-5 text-xl font-bold">遊び始め方</h2>
      <p class="mt-3">
        「CPUと遊ぶ」で{hasModes
          ? "シングルスかダブルスと"
          : ""}CPUレベルを選び、「対局を始める」を押すと練習対局が始まります。ユーザー登録は不要です。練習対局は記録されません。
      </p>
      <p class="mt-3">
        友人と遊ぶときは「公開ルームを作る」から招待URLを共有してください。公開ルーム一覧からも参加できます。人間とCPUで{capacity}席を埋め、人間全員が準備完了になったらホストが開始します。公開ルームの観戦もできます。
      </p>
    {/if}
    <h2 class="mt-5 text-xl font-bold">{questions ? "TetraBoardの主要ルール" : "主要ルール"}</h2>
    {#each content.rules as rule}<p class="mt-3">{rule}</p>{/each}
    {#if questions}
      <h2 class="mt-5 text-xl font-bold">よくある質問</h2>
      {#each questions as item}<div class="mt-4">
          <h3 class="text-base font-bold">{item.question}</h3>
          <p class="mt-2">{item.answer}</p>
        </div>{/each}
      <a
        href="/how-to-play"
        class="mt-5 inline-flex min-h-11 items-center font-bold text-brand underline"
      >
        詳しい遊び方を見る
      </a>
    {/if}
    {#if game === "four-shogi"}
      <p class="mt-3 flex flex-wrap gap-x-4 gap-y-2 font-bold text-brand underline">
        {#each fourShogiLinks as [href, label]}
          <a {href} onclick={(event) => followWithState(event, href, { scrollToTop: true })}>
            {label}
          </a>
        {/each}
      </p>
    {:else}
      <p class="mt-3 text-muted">詳しいルールはロビー上部の「遊び方」で確認できます。</p>
    {/if}
  </section>
{/snippet}

<div
  data-public-lobby={game}
  class={[
    "lobby-background text-ink min-h-[calc(100dvh-69px)] [@media(max-width:650px)]:min-h-[calc(100dvh-61px)] text-[15px] leading-[1.6]",
    appThemeClasses[gameThemes[game]],
  ]}
>
  {#if Lobby}
    {#key game}<Lobby {game} children={introduction} />{/key}
  {:else}
    <main class="max-w-[1148px] mx-auto px-5 py-6 flex flex-col gap-5">
      <div class="flex items-center gap-5">
        <span class="grid size-16 shrink-0 place-items-center">
          <LobbyBoardPreview {game} compact class="w-12!" />
        </span>
        <h1 class="text-3xl font-bold">{name}</h1>
      </div>
      {@render introduction()}
      <p role={failed ? "alert" : "status"} data-startup-status>
        {failed
          ? "画面を読み込めませんでした。アプリが更新された可能性があります。再読み込みしてください。"
          : "対局画面を読み込んでいます…"}
      </p>
      <a
        data-startup-reload
        data-sveltekit-reload
        class="text-brand underline"
        href={reloadHref ?? lobbyPath}
      >
        再読み込み
      </a>
      <noscript>対局するにはJavaScriptを有効にしてください。</noscript>
      <PrivacyLinks />
    </main>
  {/if}
</div>
