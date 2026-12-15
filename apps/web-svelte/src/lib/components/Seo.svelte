<script lang="ts">
  import type { GameId } from "@tetraboard/protocol/games";
  import { openGraphTags } from "@tetraboard/protocol/room-sharing";

  type Props = {
    /** 公開 URL（ルートのレイアウトのデータの `origin`）。 */
    origin: string;
    /** 検索の対象にする環境か（ルートのレイアウトのデータの `indexable`）。 */
    indexable: boolean;
    title: string;
    description: string;
    /** 正規のパス。canonical と og:url に使う。 */
    path: string;
    /** そのページを検索の対象から外す（今の noindex のページ）。 */
    noindex?: boolean;
    /** OGP の画像を選ぶゲーム。省くと TetraBoard の画像。 */
    game?: GameId;
  };

  let { origin, indexable, title, description, path, noindex = false, game }: Props = $props();

  const url = $derived(new URL(path, origin).href);
  const tags = $derived(openGraphTags({ title, description }, url, game));
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="description" content={description} />
  <link rel="canonical" href={url} />
  <meta name="robots" content={indexable && !noindex ? "index,follow" : "noindex, follow"} />
  {#each tags as tag (tag.key)}
    {#if tag.kind === "property"}
      <meta property={tag.key} content={tag.value} />
    {:else}
      <meta name={tag.key} content={tag.value} />
    {/if}
  {/each}
</svelte:head>
