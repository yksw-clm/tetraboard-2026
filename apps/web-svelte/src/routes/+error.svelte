<script lang="ts">
  import { page } from "$app/state";
</script>

<svelte:head>
  <title>{page.status === 404 ? "ページが見つかりません" : "エラー"} | TetraBoard</title>
  <meta name="robots" content="noindex, follow" />
</svelte:head>

<h1>{page.status === 404 ? "ページが見つかりません" : "エラーが発生しました"}</h1>
<p><a href="/" data-sveltekit-reload>トップへ戻る</a></p>
