<script lang="ts">
  import type { TournamentContent } from "#lib/server/tournamentPages.ts";
  import { fourShogiRulesPath, gameCatalog } from "@tetraboard/protocol/games";
  import { renderBreadcrumbJsonLd } from "@tetraboard/protocol/structured-data";
  import type { TournamentPageInfo } from "@tetraboard/protocol/tournament-pages";
  import {
    tournamentDetailMetadata,
    tournamentListPath,
  } from "@tetraboard/protocol/tournament-pages";
  import Seo from "../Seo.svelte";
  import PrivacyLinks from "../PrivacyLinks.svelte";
  let {
    origin,
    indexable,
    content,
    starting,
    live,
    failed = false,
  }: {
    failed?: boolean;
    live?: TournamentPageInfo;
    origin: string;
    indexable: boolean;
    content: TournamentContent;
    starting: boolean;
  } = $props();
  const breadcrumb = $derived({
    name: "大会一覧",
    url: new URL(tournamentListPath, origin).href,
  });
</script>

{#if content}
  {@const { detail, sections } = content}
  {@const metadata = live ? tournamentDetailMetadata(origin, live) : content.metadata}
  <Seo {origin} {indexable} {...metadata} path={metadata.canonical} game={detail?.game} />
  {#if starting}
    <main data-public-lobby="tournaments" class="mx-auto max-w-5xl p-6 text-ink">
      {#if sections}
        <h1>大会一覧</h1>
        {#each sections as section}
          <section>
            <h2>{section.title}</h2>
            <ul>
              {#each section.items as item}
                <li><a href={item.path}>{item.name}</a> · {item.game} · {item.date}</li>
              {/each}
            </ul>
          </section>
        {/each}
      {:else if detail}
        <h1>{detail.name}</h1>
        <dl>
          <dt>ゲーム</dt>
          <dd>{gameCatalog[detail.game].name}</dd>
          <dt>開催日時</dt>
          <dd>{detail.date}</dd>
          <dt>状態</dt>
          <dd>{detail.status}</dd>
          <dt>エントリー人数</dt>
          <dd>{detail.entryCount}人</dd>
        </dl>
        {#if detail.description}<p class="whitespace-pre-wrap">{detail.description}</p>{/if}
        {#if detail.standings}
          <h2>順位表</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">順位</th><th scope="col">名前</th><th scope="col">勝ち点</th>
              </tr>
            </thead>
            <tbody>
              {#each detail.standings as row}<tr>
                  <td>{row.rank}位</td><td>{row.name}</td><td>{row.points}点</td>
                </tr>{/each}
            </tbody>
          </table>
        {/if}
        <h2>大会ルール</h2>
        {#if detail.rulesDescription}<p class="whitespace-pre-wrap">
            {detail.rulesDescription}
          </p>{/if}
        <p>{detail.summary}</p>
        <p>{detail.settings}</p>
        {#if detail.game === "four-shogi"}
          <p>
            <a href={fourShogiRulesPath}>四人将棋のルールを見る</a>
            <a href={gameCatalog["four-shogi"].lobbyPath}>四人将棋で遊ぶ</a>
          </p>
        {/if}
        <p><a href={tournamentListPath}>大会一覧へ</a></p>
      {/if}
      <p role={failed ? "alert" : "status"} data-startup-status>
        {failed ? "画面を読み込めませんでした。アプリが更新された可能性があります。再読み込みしてください。" : "大会画面を読み込んでいます…"}
      </p>
      <a data-startup-reload href={metadata.canonical}>再読み込み</a>
      <PrivacyLinks />
    </main>
  {/if}
{:else if live}
  {@const metadata = tournamentDetailMetadata(origin, live)}
  <Seo {origin} {indexable} noindex {...metadata} path={metadata.canonical} game={live.game} />
{/if}
<svelte:head>
  {#if content}
    {@html renderBreadcrumbJsonLd(
      new URL("/", origin).href,
      breadcrumb,
      ...(content.detail
        ? [{ name: content.detail.name, url: content.metadata.canonical }]
        : []),
    )}
  {:else if !live}
    <title>TetraBoard</title>
    <meta name="robots" content="noindex,follow" />
  {/if}
</svelte:head>
