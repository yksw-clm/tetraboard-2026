<script lang="ts">
  import { gameIds, gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import { gameThemes } from "#lib/appTheme.ts";
  import type { Draft, RoomEntryIntent } from "#lib/client/roomEntry.ts";
  import Button from "#lib/components/ui/Button.svelte";
  import Switch from "#lib/components/ui/Switch.svelte";
  import PageContainer from "#lib/components/ui/PageContainer.svelte";
  import Seo from "#lib/components/Seo.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
  let selection = $state<{ game: GameId; intent: RoomEntryIntent }>();
  let selected = $state(false);
  let last = $state<GameId>();
  let draft = $state.raw<Draft>();
</script>

<Seo
  origin={data.origin}
  indexable={data.indexable}
  path="/_web/dev/room-entry"
  noindex
  title="入室ダイアログ | TetraBoard"
  description="ルームの作成と参加を確認します。"
/>
<PageContainer>
  <h1>入室ダイアログ</h1>
  <p>入力内容だけを確認し、送信しません。</p>
  <Switch label="公開ルーム一覧からの参加を試す" bind:checked={selected} />
  {#each gameIds as game}
    <div class="flex flex-wrap gap-3 items-center my-4">
      <h2>{gameCatalog[game].name}</h2>
      <Button onclick={() => (selection = { game, intent: "create" })}>ルームを作る</Button>
      <Button appearance="secondary" onclick={() => (selection = { game, intent: "join" })}>
        {selected ? "ルーム 12345 に参加" : "ルーム番号で参加"}
      </Button>
    </div>
  {/each}
</PageContainer>
{#if selection}
  {#await import("#lib/components/lobby/RoomEntryDialog.svelte") then dialog}
    <dialog.default
      {...selection}
      selectedRoomId={selected && selection.intent === "join" ? "12345" : undefined}
      theme={gameThemes[selection.game]}
      initial={last === selection.game ? draft : undefined}
      onopen={() => {}}
      onclose={(value) => {
        last = selection?.game;
        draft = value;
        selection = undefined;
      }}
      submit={async (input) => {
        const { roomCodeSchema, profileInputSchema } = await import("@tetraboard/protocol");
        if (input.intent === "join" && !roomCodeSchema.safeParse(input.roomCode).success)
          return { message: "部屋番号は5桁の数字で入力してください。" };
        if (input.avatarPresetId && !profileInputSchema.shape.name.safeParse(input.name).success)
          return { message: "ニックネームを1〜10文字で入力してください。" };
        return {};
      }}
    />
  {/await}
{/if}
