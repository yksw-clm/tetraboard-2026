<script lang="ts">
  import type { LegalDocumentKind } from "@tetraboard/protocol/legal-pages";
  import { legalDocuments, legalDocumentSignature } from "@tetraboard/protocol/privacy";
  import PrivacyLinks from "./PrivacyLinks.svelte";
  import Button from "./ui/Button.svelte";
  import Card from "./ui/Card.svelte";

  let { kind }: { kind: LegalDocumentKind } = $props();
  const doc = $derived(legalDocuments[kind]);
</script>

<!-- 現行の規約ページには Seo が出す description、canonical、共有用の画像はない。 -->
<svelte:head>
  <title>{doc.title} | TetraBoard</title>
  <meta name="robots" content="noindex,follow" />
  <meta property="og:site_name" content="TetraBoard" />
  <link rel="icon" type="image/vnd.microsoft.icon" sizes="16x16 32x32 48x48" href="/favicon.ico" />
  <link rel="icon" type="image/svg+xml" sizes="any" href="/assets/brand/tetraboard-favicon.svg" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
</svelte:head>

<div class="flex flex-col gap-5 py-8 mx-auto max-w-[600px] px-5">
  <Card wrapContent={false}>
    <h1 class="text-2xl font-bold">{doc.title}</h1>
    <p>{legalDocumentSignature(kind)}</p>
    {#each doc.sections as [title, body, link] (title)}
      <section class="flex flex-col gap-2">
        <h2 class="text-lg font-bold">{title}</h2>
        <p class="whitespace-pre-wrap leading-relaxed">{body}</p>
        {#if link}
          <p><a href={link.href} class="text-brand underline">{link.label}</a></p>
        {/if}
      </section>
    {/each}
    <a href="mailto:support@tetraboard.net" class="text-brand underline">support@tetraboard.net</a>
  </Card>
  <PrivacyLinks />
  <div><Button href="/" appearance="quiet">ロビーへ</Button></div>
</div>
