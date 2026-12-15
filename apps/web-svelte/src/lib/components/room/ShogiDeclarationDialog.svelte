<script lang="ts">
  import Modal from "../ui/Modal.svelte";
  import Button from "../ui/Button.svelte";
  let { canPlay, moveNumber, onDeclare }: {
    canPlay: boolean;
    moveNumber: number;
    onDeclare(): void;
  } = $props();
  let open = $state(false);
  function declare() {
    onDeclare();
    open = false;
  }
</script>

{#if canPlay && moveNumber < 500}
  <Button size="compact" appearance="secondary" onclick={() => (open = true)}>入玉宣言</Button>
  {#if open}
    <Modal open compact theme="shogi" title="入玉を宣言しますか？" onclose={() => (open = false)}>
      <p>敵陣に玉と玉以外の駒10枚以上があり、王手がかかっていないことが条件です。敵陣の駒と持ち駒の合計が31点以上なら勝利、24〜30点なら引き分けです。条件を満たさない宣言は敗北になります。</p>
      <div class="mt-4 flex justify-end gap-2">
        <Button size="compact" appearance="secondary" onclick={() => (open = false)}>キャンセル</Button>
        <Button size="compact" onclick={declare}>宣言する</Button>
      </div>
    </Modal>
  {/if}
{/if}
