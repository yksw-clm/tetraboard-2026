<script lang="ts">
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import {
    roomMainTimePresets,
    roomByoyomiPresets,
    roomTimeControlSchema,
  } from "@tetraboard/protocol";
  import type { Draft } from "../../client/roomEntry.ts";
  import RadioGroup from "../ui/RadioGroup.svelte";
  import Select from "../ui/Select.svelte";
  let { draft = $bindable(), game, busy }: { draft: Draft; game: GameId; busy: boolean } = $props();
  const clocks = [
    {
      field: "mainTimeMs",
      label: "持ち時間",
      presets: roomMainTimePresets,
      unit: "分",
      divisor: 60000,
      other: "byoyomiMs",
    },
    {
      field: "byoyomiMs",
      label: "秒読み",
      presets: roomByoyomiPresets,
      unit: "秒",
      divisor: 1000,
      other: "mainTimeMs",
    },
  ] as const;
</script>

{#if gameCatalog[game].hasModes}
  <div class="flex flex-col gap-[10px] min-w-0">
    <span class="label text-[13px] font-[650]!">対局モード</span>
    <RadioGroup
      cards
      label="対局モード"
      name="mode"
      items={[
        { value: "singles", label: "シングルス", description: "4人で個人戦", disabled: busy },
        { value: "doubles", label: "ダブルス", description: "2対2のチーム戦", disabled: busy },
      ]}
      bind:value={
        () => draft.mode,
        (v) => {
          if (v === "singles" || v === "doubles") draft.mode = v;
        }
      }
    />
  </div>
{/if}
{#if game === "gomoku" || game === "four-shogi"}
  {@const key = game === "gomoku" ? "forbiddenRules" : "threePlayerAttackProhibited"}
  {@const label = game === "gomoku" ? "禁手ルール" : "三人攻撃禁止"}
  <div class="flex flex-wrap gap-2 min-w-0">
    <span class="label text-[13px] font-[650]!">{label}</span>
    <RadioGroup
      horizontal
      {label}
      items={[
        { value: "on", label: "ON", disabled: busy },
        { value: "off", label: "OFF", disabled: busy },
      ]}
      bind:value={() => (draft[key] ? "on" : "off"), (v) => (draft[key] = v === "on")}
    />
    <p class="text-xs text-muted">
      {game === "gomoku"
        ? "ONでは黒の三三・四四・長連を禁止します。"
        : "ONでは4人が生存するシングルスで、3人が同じ相手へ攻撃する手を制限します。"}
    </p>
  </div>
{/if}
<div>
  <div class="grid grid-cols-2 gap-3 min-w-0">
    {#each clocks as { field, label, presets, unit, divisor, other }}
      <Select
        {label}
        disabled={busy}
        items={presets.map((v) => ({
          value: String(v),
          label: v === 0 ? "なし" : v / divisor + unit,
          disabled: v === 0 && draft.timeControl[other] === 0,
        }))}
        bind:value={
          () => String(draft.timeControl[field]),
          (v) => {
            const parsed = roomTimeControlSchema.safeParse({
              ...draft.timeControl,
              [field]: Number(v),
            });
            if (parsed.success) draft.timeControl = parsed.data;
          }
        }
      />
    {/each}
  </div>
  <p class="mt-2 text-xs text-muted">持ち時間と秒読みの両方をなしにはできません。</p>
</div>
