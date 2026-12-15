<script lang="ts">
  import { onMount } from "svelte";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { renderBreadcrumbWithFaqJsonLd } from "@tetraboard/protocol/structured-data";
  import Seo from "#lib/components/Seo.svelte";
  import PrivacyLinks from "#lib/components/PrivacyLinks.svelte";
  import SiteFooter from "#lib/components/SiteFooter.svelte";
  import LobbyBoardPreview from "#lib/components/lobby/LobbyBoardPreview.svelte";
  import { footerLinks } from "#lib/navigation.ts";
  import { appThemeClasses, gameThemes } from "#lib/appTheme.ts";
  import { loadGameLobby } from "./loadGameLobby.ts";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  const { game, content, questions, origin, indexable } = $derived(data);
  const { name, lobbyPath } = $derived(gameCatalog[game]);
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
  {@html renderBreadcrumbWithFaqJsonLd(origin + "/", { name, url: origin + lobbyPath }, questions)}
</svelte:head>

{#snippet introduction()}
  <section
    aria-label="{name}の紹介"
    class="rounded-lg border border-solid border-lobby-footer-line p-5 leading-relaxed bg-white"
  >
    <h2 class="text-xl font-bold">{content.introductionHeading ?? "ゲーム概要"}</h2>
    <p class="mt-3">{content.overview}</p>
    <h2 class="mt-5 text-xl font-bold">ひとりでCPUと遊ぶ</h2>
    <p class="mt-3">
      アプリのインストールやユーザー登録なしで練習できます。練習対局は記録されません。
    </p>
    <ol class="mt-3 list-decimal space-y-2 pl-5">
      <li>ロビー上部の「CPUと遊ぶ」を押します。</li>
      <li>CPUレベルを選びます。</li>
      <li>「対局を始める」を押すと、CPU1人との練習対局が始まります。</li>
    </ol>
    <h2 class="mt-5 text-xl font-bold">二人用の{name}をWebで遊ぶには</h2>
    <ol class="mt-3 list-decimal space-y-2 pl-5">
      <li>ロビー上部の「公開ルームを作る」から部屋を作成します。</li>
      <li>部屋の招待URLを友達に送り、友達がWebブラウザで開いて参加します。</li>
      <li>人間全員が「準備完了」にし、ホストが「対局開始」を押します。</li>
    </ol>
    <p class="mt-3">
      招待URLを共有した部屋も公開ルーム一覧に掲載され、他の人が参加・観戦できます。全員が準備完了になっても、自動では始まりません。公開ルームでひとりで遊ぶ場合は、ホストがCPUを追加できます。
    </p>
    <h2 class="mt-5 text-xl font-bold">TetraBoardの主要ルール</h2>
    {#each content.rules as rule}<p class="mt-3">{rule}</p>{/each}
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
    <p class="mt-3 text-muted">詳しいルールはロビー上部の「遊び方」で確認できます。</p>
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
    {#key game}<Lobby {game}>
        {@render introduction()}
        <SiteFooter links={footerLinks} />
      </Lobby>{/key}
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
