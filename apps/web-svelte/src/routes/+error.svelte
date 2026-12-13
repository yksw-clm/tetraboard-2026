<script lang="ts">
  import { page } from "$app/state";
  import PageContainer from "#lib/components/ui/PageContainer.svelte";
</script>

<svelte:head>
  <title>{page.status === 404 ? "ページが見つかりません" : "エラー"} | TetraBoard</title>
  <meta name="robots" content="noindex, follow" />
</svelte:head>

<PageContainer>
  <h1>{page.status === 404 ? "ページが見つかりません" : "エラーが発生しました"}</h1>
  <p><a href="/" data-sveltekit-reload>トップへ戻る</a></p>
</PageContainer>
