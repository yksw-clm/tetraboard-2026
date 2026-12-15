<script lang="ts">
  import { formationCatalog } from "@tetraboard/four-shogi/formation-catalog";
  import type { Records } from "./records.svelte.ts";
  import Modal from "../ui/Modal.svelte";
  import Button from "../ui/Button.svelte";
  import StatsTable from "./StatsTable.svelte";
  let { resource }: { resource: Records["formations"] } = $props();
  let selected = $state.raw<(typeof formationCatalog)[number]>();
  const stats = $derived(resource.data?.find((entry) => entry.id === selected?.id));
</script>

<section
  aria-labelledby="formation-stats-title"
  class="min-w-0 border-0 border-t border-solid border-line pt-4"
>
  <h3 id="formation-stats-title" class="mb-3 text-base font-bold">戦法別戦績</h3>
  {#if resource.pending}<p role="status" class="text-sm text-muted">
      戦法別戦績を読み込んでいます…
    </p>{/if}
  {#if resource.data}
    <div class="flex min-w-0 gap-3 overflow-x-auto pb-3" aria-label="戦法一覧">
      {#each formationCatalog as formation}
        {@const experienced = resource.data.some((entry) => entry.id === formation.id)}
        <Button
          appearance="secondary"
          disabled={!experienced}
          label={experienced ? formation.name + "の戦績" : "未経験の戦法"}
          onclick={() => (selected = formation)}
          class="w-[180px] shrink-0 flex-col justify-start! gap-2 rounded-panel! p-3! whitespace-normal text-sm! disabled:opacity-100!"
        >
          <span
            class="flex h-[120px] w-full items-center justify-center rounded-control bg-surface-muted"
            aria-hidden="true"
          >
            {#if experienced}<img
                src="/four-shogi/formations/{formation.id}.jpg"
                alt=""
                loading="lazy"
                class="h-full w-full object-contain"
              />{:else}<span class="text-3xl text-muted">?</span>{/if}
          </span>
          <span class="min-h-10 w-full text-center wrap-anywhere">
            {experienced ? formation.name : "???"}
          </span>
        </Button>
      {/each}
    </div>
    <p class="mt-1 text-xs text-muted">複数の戦法を使用した対局は、それぞれの戦法に集計します。</p>
  {/if}
  {#if resource.error}
    <div class="mt-3 flex flex-col items-start gap-2">
      <p role="alert" class="text-sm text-danger">戦法別戦績を取得できませんでした。</p>
      <Button
        appearance="secondary"
        size="compact"
        label="戦法別戦績を再試行"
        disabled={!!resource.pending}
        pending={resource.pending === "retry"}
        onclick={() => resource.load("retry")}
      >
        再試行
      </Button>
    </div>
  {/if}
  {#if stats && selected}
    <Modal open title={selected.name} theme="four-shogi" onclose={() => (selected = undefined)}>
      <p class="mb-4 text-sm text-muted">この戦法を使用した対局の戦績です。</p>
      <StatsTable {stats} formation={selected.name} />
    </Modal>
  {/if}
</section>
