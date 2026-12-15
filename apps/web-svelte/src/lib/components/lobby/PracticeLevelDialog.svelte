<script lang="ts">
  import { onMount, tick } from "svelte";
  import { gameCatalog, practicePath, type GameId } from "@tetraboard/protocol/games";
  import { gameThemes } from "#lib/appTheme.ts";
  import Modal from "../ui/Modal.svelte";
  import RadioGroup from "../ui/RadioGroup.svelte";
  import Button from "../ui/Button.svelte";
  let { game, onclose }: { game: GameId; onclose: () => void } = $props();
  const hasModes = $derived(gameCatalog[game].hasModes);
  let mode = $state("singles");
  let level = $state("1");
  let form: HTMLFormElement;
  const key = $derived("tetraboard:practice-options:" + game);
  onMount(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
      if (hasModes && saved?.mode === "doubles") mode = "doubles";
      if (saved?.level === 2) level = "2";
    } catch {
      /* 保存先が使えないときは初期値。 */
    }
    void tick().then(() => form?.querySelector<HTMLInputElement>("input:checked")?.focus());
  });
  function start(event: SubmitEvent) {
    event.preventDefault();
    try {
      sessionStorage.setItem(key, JSON.stringify({ level: Number(level), mode }));
    } catch {
      /* 保存できなくても対局を始めます。 */
    }
    window.location.assign(practicePath(game));
  }
</script>

<Modal open title="CPUと遊ぶ" compactHeader theme={gameThemes[game]} {onclose}>
  <div class="flex flex-col gap-1 text-[13px] leading-[1.8] text-muted">
    <p>CPUと対局します。</p>
    <p>この対局は記録されません。</p>
  </div>
  <form bind:this={form} class="mt-[22px] flex flex-col gap-[22px]" onsubmit={start}>
    {#if hasModes}
      <div class="flex flex-col gap-[10px] min-w-0">
        <span class="label text-[13px] font-[650]!">モード</span>
        <RadioGroup
          label="モード"
          name="mode"
          cards
          bind:value={mode}
          items={[
            { value: "singles", label: "シングルス", description: "CPU3人と順位を競います。" },
            {
              value: "doubles",
              label: "ダブルス",
              description: "味方のCPU1人と組み、CPU2人のチームと対戦します。",
            },
          ]}
        />
      </div>
    {/if}
    <div class="flex flex-col gap-[10px] min-w-0">
      <span class="label text-[13px] font-[650]!">CPUレベル</span>
      <RadioGroup
        label="CPUレベル"
        name="cpu-level"
        cards
        bind:value={level}
        items={[
          { value: "1", label: "Lv1（よわい）" },
          { value: "2", label: "Lv2（ふつう）" },
        ]}
      />
    </div>
    <div class="flex gap-3 [&>*]:flex-1">
      <Button appearance="secondary" class="min-h-12!" onclick={onclose}>キャンセル</Button><Button
        type="submit"
        class="min-h-12!"
      >
        対局を始める
      </Button>
    </div>
  </form>
</Modal>
