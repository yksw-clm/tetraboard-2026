<script lang="ts">
  import {
    ownProfileHeaderSchema,
    profileHeaderAccountPath,
    type OwnProfileHeader,
  } from "@tetraboard/protocol/profile-header";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  let { src, viewer, busy }: { src?: string; viewer: string; busy: boolean } = $props();
  let view = $state.raw<OwnProfileHeader>();
  $effect(() => {
    const owner = viewer;
    const controller = new AbortController();
    void fetch("/api" + profileHeaderAccountPath, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const data = ownProfileHeaderSchema.parse(await response.json());
        if (!controller.signal.aborted && data.viewerRef === owner) view = data;
      })
      .catch(() => {});
    return () => controller.abort();
  });
  // T15d で編集ダイアログを付ける
  const camera =
    "absolute! left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 size-11 min-h-11! rounded-full! border-0! bg-black/50! p-0! text-white! enabled:hover:bg-black/65! enabled:hover:text-white!";
</script>

{#if view?.canReplace}
  <fieldset class="mb-6 flex min-w-0 flex-col gap-3 rounded-lg border border-line p-3">
    <legend class="px-1 font-semibold">
      ヘッダー画像<span
        class="ml-2 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900"
      >
        Premium
      </span>
    </legend>
    <div class="relative aspect-[4/1] w-full rounded-lg bg-surface-muted">
      {#if src}<img
          {src}
          class="aspect-[4/1] w-full rounded-lg object-cover"
          alt=""
          draggable="false"
        />{/if}
      <Button
        appearance="quiet"
        label={view.hasImage ? "別の画像を選ぶ" : "ヘッダー画像を選ぶ"}
        class={camera}
        disabled={busy}
      >
        <Icon name="camera" class="size-6" />
      </Button>
    </div>
  </fieldset>
{/if}
