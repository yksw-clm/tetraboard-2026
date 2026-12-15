<script lang="ts">
  import { fourShogiRulesPath, gameCatalog } from "@tetraboard/protocol/games";
  import { tournamentListPath } from "@tetraboard/protocol/tournament-pages";
  import { fourShogiRulesMetadata } from "@tetraboard/protocol/four-shogi-rules-metadata";
  import { renderBreadcrumbJsonLd } from "@tetraboard/protocol/structured-data";
  import board from "#lib/assets/shogi/board-wood.webp";
  import Seo from "#lib/components/Seo.svelte";
  import { appThemeClasses } from "#lib/appTheme.ts";
  import FourShogiRules from "#lib/components/lobby/rules/FourShogiRules.svelte";
  import InitialPositionDiagram from "./InitialPositionDiagram.svelte";
  import PieceMovesDiagrams from "./PieceMovesDiagrams.svelte";
  import PromotionZoneDiagram from "./PromotionZoneDiagram.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  const game = gameCatalog["four-shogi"];
  const breadcrumbs = $derived(renderBreadcrumbJsonLd(
    `${data.origin}/`,
    { name: game.name, url: data.origin + game.lobbyPath },
    { name: "ルール", url: data.origin + fourShogiRulesPath },
  ));

  const rulesPageSections = [
    {
      heading: "勝ち方のコツ",
      items: [
        {
          title: "王手で手番の順番が変わる",
          body: "王手を受けた人は、通常の順番を飛ばして応手を指します。王手をかけると次に指す人が変わるので、指す前に、その手のあとで誰の手番になるかを確かめましょう。",
        },
        {
          title: "3人の相手を同時に見る",
          body: "相手は左・右・正面の3人で、どの方向からも駒が来ます。1人の相手だけを見ず、自分の王に利いている駒がないかを毎手確かめましょう。",
        },
        {
          title: "駒が少ないので1枚が重い",
          body: "1人の駒は9枚で、角・桂・香はありません。取った駒は持ち駒として打てるので、駒を取られないこと、取れる駒を見逃さないことが大切です。",
        },
        {
          title: "脱落した人の駒を取る",
          body: "脱落した人の王以外の盤上の駒は利きを失い、生き残った人が取って持ち駒にできます。脱落が出たら、取れる駒がないか盤上を見直しましょう。",
        },
        {
          title: "三人攻撃禁止を意識する",
          body: "ONのとき、4人全員が生存しているシングルスで、2人が同じ相手への攻撃状態を続けている間、残る1人の新しい攻撃が制限されます。王手への応手などには例外があり、誰かが脱落した後は作用しません。",
        },
      ],
    },
    {
      heading: "よくある質問",
      items: [
        {
          title: "通常の将棋との違いは？",
          body: "4人で9×9の盤を囲み、1人の駒は王・飛車・金2枚・銀2枚・歩3枚の9枚で、角・桂・香は使いません。王手を受けた人の応手が通常の手番より優先され、詰んだ人から脱落します。取った駒を打てることや、二歩・打ち歩詰めの禁止は通常の将棋と同じです。",
        },
        {
          title: "4人そろわなくても遊べる？",
          body: "ロビーの「CPUと遊ぶ」からシングルスかダブルス、CPUレベルを選ぶと、ひとりで練習対局を始められます。練習対局は記録されません。友達と遊ぶ部屋では、ホストが足りない席にCPUを追加できます。いずれもアカウントの登録は要りません。",
        },
        {
          title: "大会はある？",
          body: "毎週土曜の夜に四人将棋などの大会を開いています。日程と過去の結果は大会一覧で見られます。",
        },
      ],
    },
  ];
</script>

<Seo origin={data.origin} indexable={data.indexable} title={fourShogiRulesMetadata.title}
  description={fourShogiRulesMetadata.description} path={fourShogiRulesPath} game="four-shogi" />

<svelte:head>
  <link rel="preload" as="image" href={board} fetchpriority="high" />
  {@html breadcrumbs}
</svelte:head>

<div
  class={`lobby-background flex-1 text-ink ${appThemeClasses[data.shell.theme]}`}
>
  <main class="mx-auto flex max-w-[920px] flex-col gap-6 px-5 py-8">
    <div class="space-y-2">
      <h1 class="text-3xl font-bold">{fourShogiRulesMetadata.heading}</h1>
      <p class="leading-relaxed">
        四人将棋（4人将棋）の初期配置、駒の動き、成りを図で見てみましょう。
      </p>
    </div>
    <div class="grid gap-4 md:grid-cols-[1fr_1.6fr]">
      <section class="space-y-3 rounded-lg border border-solid border-lobby-footer-line bg-white p-4">
        <h2 class="text-xl font-bold">初期配置</h2>
        <InitialPositionDiagram />
      </section>
      <section class="space-y-3 rounded-lg border border-solid border-lobby-footer-line bg-white p-4">
        <h2 class="text-xl font-bold">駒の動き</h2>
        <p class="text-sm leading-relaxed">
          図の上が駒の前です。丸は1マス、矢印は途中に駒がなければ何マスでも進める方向です。
        </p>
        <PieceMovesDiagrams />
        <p class="text-sm leading-relaxed">成った銀と歩は金と同じ動きです。</p>
      </section>
    </div>
    <section class="space-y-3 rounded-lg border border-solid border-lobby-footer-line bg-white p-4">
      <h2 class="text-xl font-bold">成れる区域</h2>
      <p class="text-sm leading-relaxed">
        どの陣営でも、自分から見て対面側の3段で成れます。図は南から見た例です。
      </p>
      <PromotionZoneDiagram />
    </section>
    <div class="flex flex-col gap-5 rounded-lg border border-solid border-lobby-footer-line bg-white p-5 leading-relaxed [&_h2]:mb-2 [&_h2]:text-xl [&_section_p+p]:mt-2">
      <FourShogiRules heading="h2" />
    </div>
    {#each rulesPageSections as { heading, items } (heading)}
      <section
        class="space-y-4 rounded-lg border border-solid border-lobby-footer-line bg-white p-5 leading-relaxed"
      >
        <h2 class="text-xl font-bold">{heading}</h2>
        {#each items as { title, body } (title)}
          <div>
            <h3 class="text-base font-bold">{title}</h3>
            <p class="mt-2">{body}</p>
          </div>
        {/each}
      </section>
    {/each}
    <div class="flex flex-wrap items-center gap-4">
      <a
        href={game.lobbyPath}
        data-sveltekit-reload
        class="inline-flex min-h-12 items-center justify-center rounded-control bg-primary px-[18px] py-2 text-[15px] font-[650] text-primary-foreground no-underline shadow-action hover:bg-primary-hover focus-visible:outline-[3px] focus-visible:outline-focus focus-visible:outline-offset-4"
      >
        四人将棋で遊ぶ
      </a>
      <a
        href={tournamentListPath}
        data-sveltekit-reload
        class="inline-flex min-h-11 items-center font-bold text-brand underline"
      >
        大会の日程と結果
      </a>
    </div>
  </main>
</div>
