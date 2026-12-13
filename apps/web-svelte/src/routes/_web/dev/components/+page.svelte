<script lang="ts">
  import pawn from "#lib/assets/shogi/up_pawn.png";
  import rook from "#lib/assets/shogi/up_rook.png";
  import silver from "#lib/assets/shogi/up_silver.png";
  import Seo from "#lib/components/Seo.svelte";
  import SiteHeader from "#lib/components/SiteHeader.svelte";
  import Avatar from "#lib/components/ui/Avatar.svelte";
  import Badge from "#lib/components/ui/Badge.svelte";
  import BottomBar from "#lib/components/ui/BottomBar.svelte";
  import Button from "#lib/components/ui/Button.svelte";
  import Chip from "#lib/components/ui/Chip.svelte";
  import ChoiceRow from "#lib/components/ui/ChoiceRow.svelte";
  import EmptyState from "#lib/components/ui/EmptyState.svelte";
  import Felt from "#lib/components/ui/Felt.svelte";
  import GameCard from "#lib/components/ui/GameCard.svelte";
  import GameIcon from "#lib/components/ui/GameIcon.svelte";
  import HandStand, { type HandStandSlot } from "#lib/components/ui/HandStand.svelte";
  import IconButton from "#lib/components/ui/IconButton.svelte";
  import ListRow from "#lib/components/ui/ListRow.svelte";
  import Modal from "#lib/components/ui/Modal.svelte";
  import PageContainer from "#lib/components/ui/PageContainer.svelte";
  import PageTabs from "#lib/components/ui/PageTabs.svelte";
  import Panel from "#lib/components/ui/Panel.svelte";
  import PlayerCard from "#lib/components/ui/PlayerCard.svelte";
  import RankTile from "#lib/components/ui/RankTile.svelte";
  import SegmentedControl from "#lib/components/ui/SegmentedControl.svelte";
  import StatTile from "#lib/components/ui/StatTile.svelte";
  import Switch from "#lib/components/ui/Switch.svelte";
  import TextField from "#lib/components/ui/TextField.svelte";
  import TextLink from "#lib/components/ui/TextLink.svelte";
  import { games } from "#lib/games.ts";
  import type { PageProps } from "./$types";

  // 共通の部品をモックの「コンポーネント」「デザイントークン（案）」と見比べるための試しのページ。
  // 本番ではサーバーの Worker へ渡す（hooks.server.ts の isDevelopmentOnlyRoute）。
  let { data }: PageProps = $props();

  let filter = $state<"all" | "two" | "four-shogi">("all");
  let format = $state<"singles" | "doubles">("singles");
  let notify = $state(true);
  let notifyOff = $state(false);
  let time = $state(5);
  let tab = $state<"play" | "rules" | "ranking" | "posts">("play");
  let sheetOpen = $state(false);
  let dialogOpen = $state(false);
  let move = $state(38);

  const hand: HandStandSlot[] = [
    { src: pawn, label: "歩", count: 2 },
    { src: silver, label: "銀", count: 1 },
    null,
    { src: rook, label: "飛", count: 1 },
  ];

  const colors = [
    ["下地", "--tb-color-bg", "#F1F6EE", "うすい緑＋盤の目"],
    ["面", "--tb-color-surface", "#FFFFFF", "カード・ヘッダー"],
    ["線", "--tb-color-line", "#D6E2D2", "枠と区切り線"],
    ["墨", "--tb-color-ink", "#15201A", "文字（緑みの黒）"],
    ["補助の文字", "--tb-color-ink-muted", "#4A5A50", "説明・ラベル"],
    ["卓の緑", "--tb-color-felt", "#0F4D2C", "最初の画面・暗い面"],
    ["主ボタンの緑", "--tb-color-primary", "#23891B", "遊ぶ・主ボタン（文字は白）"],
    ["芝の緑", "--tb-color-turf", "#6CC02A", "盤の絵・光の輪"],
    ["若葉", "--tb-color-lime", "#B5EB7C", "卓の緑の上の強調"],
    ["リンクの緑", "--tb-color-link", "#2A7F16", "リンク・選択中"],
    ["石・赤", "--tb-color-stone-red", "#FF1512", "席・飾り（ロゴの石）"],
    ["石・青", "--tb-color-stone-blue", "#0F8BE4", "席・飾り（ロゴの石）"],
    ["金", "--tb-color-gold", "#F2BC3B", "大会・四人将棋"],
    ["四人将棋", "--tb-game-four-shogi", "", "ゲームの色"],
    ["四人リバーシ", "--tb-game-four-reversi", "", "ゲームの色"],
    ["五目並べ", "--tb-game-gomoku", "", "ゲームの色"],
    ["将棋", "--tb-game-shogi", "", "ゲームの色"],
    ["リバーシ", "--tb-game-reversi", "", "ゲームの色"],
    ["四人五目並べ", "--tb-game-four-gomoku", "", "ゲームの色"],
  ] as const;
</script>

<Seo
  origin={data.origin}
  indexable={data.indexable}
  title="部品の確認 | TetraBoard"
  description="SvelteKit の画面の共通の部品を確かめるための開発用のページです。"
  path="/_web/dev/components"
  noindex
/>

<PageContainer>
  <div class="page">
    <div class="intro">
      <h1>部品の確認</h1>
      <p>
        モックの「コンポーネント」と「デザイントークン（案）」に合わせた共通の部品です。本番では出しません。
      </p>
    </div>

    <section class="sec">
      <h2>色</h2>
      <div class="swatches">
        {#each colors as [name, token, hex, use] (token)}
          <div class="swatch">
            <span class="chip-color" style:background="var({token})"></span>
            <span class="swatch-text">
              <strong>{name}</strong>
              <code>{hex || token}</code>
              <span>{use}</span>
            </span>
          </div>
        {/each}
      </div>
    </section>

    <section class="sec">
      <h2>文字</h2>
      <Panel>
        <dl class="type">
          <dt>Display 52</dt>
          <dd class="display">いつでも、誰とでも。</dd>
          <dt>H1 30〜36</dt>
          <dd class="h1">遊べるゲーム</dd>
          <dt>H2 18</dt>
          <dd class="h2">大会の予定</dd>
          <dt>Body 15</dt>
          <dd>ルームのURLを送れば、同じ盤で遊べます。</dd>
          <dt>Small 12</dt>
          <dd class="small">直近24時間の対局</dd>
          <dt>Number</dt>
          <dd class="tb-number number">1500</dd>
        </dl>
      </Panel>
    </section>

    <section class="sec">
      <h2>ボタン</h2>
      <div class="grid">
        <Panel>
          <h3>主ボタン（緑）</h3>
          <div class="demo">
            <Button size="lg">もう一局</Button>
            <Button>エントリーする</Button>
            <Button size="sm">送る</Button>
          </div>
          <span class="label">高さ 52 / 44 / 40px・角は丸・押すと少し縮む</span>
        </Panel>
        <Panel>
          <h3>ライム（濃い緑の上の主ボタン）</h3>
          <div class="demo dark">
            <Button variant="lime" href="/_web/dev/components">ゲームを選ぶ</Button>
            <Button variant="outline-dark">遊び方を見る</Button>
          </div>
        </Panel>
        <Panel>
          <h3>白いボタン（枠つき）</h3>
          <div class="demo">
            <Button variant="outline">結果を共有</Button>
            <Button variant="outline" size="sm">CPUを入れる</Button>
          </div>
        </Panel>
        <Panel>
          <h3>危ない操作</h3>
          <div class="demo">
            <Button variant="danger" size="sm" onclick={() => (dialogOpen = true)}>投了</Button>
            <TextLink href="/_web/dev/components" tone="danger">アカウントを削除する</TextLink>
          </div>
        </Panel>
        <Panel>
          <h3>アイコンだけのボタン</h3>
          <div class="demo">
            <IconButton icon="share" label="共有" />
            <IconButton icon="chat" label="チャット" count={2} />
            <IconButton icon="more" label="その他" />
            <IconButton icon="star" label="お気に入り" />
          </div>
        </Panel>
        <Panel>
          <h3>文字のリンク</h3>
          <div class="demo">
            <TextLink href="/_web/dev/components">すべてのゲームを見る</TextLink>
          </div>
        </Panel>
      </div>
    </section>

    <section class="sec">
      <h2>選ぶ・入れる</h2>
      <div class="grid">
        <Panel>
          <h3>絞り込みのチップ</h3>
          <div class="demo">
            <Chip pressed={filter === "all"} onclick={() => (filter = "all")}>すべて</Chip>
            <Chip pressed={filter === "two"} onclick={() => (filter = "two")}>2人</Chip>
            <Chip pressed={filter === "four-shogi"} onclick={() => (filter = "four-shogi")}>
              {#snippet leading()}<GameIcon game="four-shogi" size={14} />{/snippet}
              四人将棋
            </Chip>
          </div>
        </Panel>
        <Panel>
          <h3>切り替え（2つから選ぶ）</h3>
          <div class="demo">
            <SegmentedControl
              label="形式"
              bind:value={format}
              options={[
                { value: "singles", label: "シングルス" },
                { value: "doubles", label: "ダブルス" },
              ]}
            />
          </div>
        </Panel>
        <Panel>
          <h3>スイッチ</h3>
          <div class="demo">
            <Switch label="お知らせ" bind:checked={notify} />
            <Switch label="音" bind:checked={notifyOff} />
          </div>
        </Panel>
        <Panel>
          <h3>選択肢の列</h3>
          <div class="demo">
            <ChoiceRow
              label="持ち時間"
              bind:value={time}
              options={[
                { value: 3, label: "3分" },
                { value: 5, label: "5分" },
                { value: 10, label: "10分" },
              ]}
            />
          </div>
        </Panel>
        <Panel>
          <h3>文字の入力</h3>
          <div class="demo column">
            <TextField shape="pill" placeholder="メッセージ（100文字まで）" aria-label="メッセージ" />
            <TextField value="てとら" aria-label="名前" />
          </div>
        </Panel>
        <Panel>
          <h3>つまみ</h3>
          <div class="demo column">
            <span class="tb-number">{move}手目 / 64手</span>
            <input class="range" type="range" min="0" max="64" bind:value={move} aria-label="手数" />
          </div>
        </Panel>
      </div>
    </section>

    <section class="sec">
      <h2>印（バッジ）</h2>
      <Panel>
        <div class="demo">
          <Badge tone="success">手番</Badge>
          <Badge tone="warning">秒読み</Badge>
          <Badge tone="success">準備OK</Badge>
          <Badge>準備中</Badge>
          <Badge tone="hot">いま人気</Badge>
          <Badge tone="recommend">おすすめ</Badge>
          <Badge tone="success">運営</Badge>
          <Badge tone="new">NEW</Badge>
          <Badge tone="open">受付中</Badge>
          <Badge tone="live">開催中</Badge>
          <Badge tone="award">大会優勝 ×2</Badge>
          <RankTile rank={1} />
          <RankTile rank={3} />
        </div>
      </Panel>
    </section>

    <section class="sec">
      <h2>プレイヤー</h2>
      <div class="grid">
        <Panel>
          <h3>アイコン（いつも円形）</h3>
          <div class="demo">
            <Avatar size={24} />
            <Avatar size={28} tone="red" />
            <Avatar size={36} tone="green" ring="var(--tb-color-alert)" />
            <Avatar size={46} tone="purple" ring="#0866b8" />
            <Avatar size={64} tone="gray" />
            <Avatar size={96} tone="gold" />
          </div>
          <span class="label">24 / 28 / 36 / 46 / 64 / 96px</span>
        </Panel>
        <Panel class="wide">
          <h3>プレイヤーカード</h3>
          <div class="demo">
            <PlayerCard name="てとら" tone="red" seatColor="#c80a08" turn clock="03:55" />
            <PlayerCard
              name="あかつきのしょうぎし"
              tone="green"
              seatColor="#2d6b0c"
              clock="00:28"
              lowTime
            />
            <PlayerCard name="" vacant />
          </div>
          <div class="demo">
            <PlayerCard name="てとら" tone="red" seatColor="#c80a08" turn clock="03:55" compact />
            <PlayerCard
              name="ＷＷＷＷＷＷＷＷＷＷ"
              tone="blue"
              seatColor="#0866b8"
              clock="00:28"
              lowTime
              compact
            />
          </div>
          <span class="label">
            上: PC 220×64px。下: スマホ 182×52px（2 枚目は全角 10 文字の名前）
          </span>
        </Panel>
        <Panel class="wide">
          <h3>持ち駒台</h3>
          <div class="demo top">
            <HandStand slots={hand} label="南の人の持ち駒" />
            <HandStand slots={hand} orientation="vertical" rotation={270} label="西の人の持ち駒" />
            <HandStand slots={hand} compact label="スマホの持ち駒" />
          </div>
          <span class="label">横（南・北）と縦（東・西）。PCは240×64、スマホは横46pxの高さ</span>
        </Panel>
      </div>
    </section>

    <section class="sec">
      <h2>カードと枠</h2>
      <div class="grid">
        <Panel>
          <h3>パネル（白い枠）</h3>
          <div class="demo"><Panel class="stretch"><span>中身</span></Panel></div>
        </Panel>
        <Panel>
          <h3>濃い緑の帯（フェルト）</h3>
          <div class="demo"><Felt class="stretch"><span>続きから遊ぶ</span></Felt></div>
        </Panel>
        <Panel>
          <h3>ゲームのカード</h3>
          <div class="demo">
            <div class="card-box"><GameCard game="four-shogi" /></div>
          </div>
        </Panel>
        <Panel>
          <h3>数字のタイル</h3>
          <div class="demo">
            <StatTile label="1位" value={15} unit="31%" />
            <StatTile label="平均順位" value="2.1" />
          </div>
        </Panel>
        <Panel>
          <h3>リストの行</h3>
          <div class="demo column">
            <ListRow title="第10回 四人将棋大会" description="12月19日（土）20:00〜">
              {#snippet leading()}<GameIcon game="four-shogi" />{/snippet}
              {#snippet trailing()}<Button variant="outline" size="sm">くわしく</Button>{/snippet}
            </ListRow>
            <ListRow title="第11回 四人将棋大会" description="12月26日（土）20:00〜">
              {#snippet leading()}<GameIcon game="four-shogi" />{/snippet}
              {#snippet trailing()}<Button variant="outline" size="sm">くわしく</Button>{/snippet}
            </ListRow>
          </div>
        </Panel>
        <Panel>
          <h3>まだないとき</h3>
          <EmptyState
            title="待っているルームはありません"
            description="レート戦か、ルームを作って始めましょう"
          >
            {#snippet action()}<Button size="sm">ルームを作る</Button>{/snippet}
          </EmptyState>
        </Panel>
      </div>
    </section>

    <section class="sec">
      <h2>ゲーム（ゲームの定義から並べる）</h2>
      <div class="games">
        {#each games as game (game.id)}
          <GameCard game={game.id} />
        {/each}
      </div>
      <Panel>
        <div class="demo">
          {#each games as game (game.id)}
            <span class="icon-sample">
              <GameIcon game={game.id} size={24} />
              <GameIcon game={game.id} />
              {game.name}
            </span>
          {/each}
        </div>
      </Panel>
    </section>

    <section class="sec">
      <h2>画面の骨組み</h2>
      <Panel padding="0" class="header-sample">
        <SiteHeader variant="intro" />
      </Panel>
      <span class="label">紹介ページ（/）のヘッダー。ほかのページのヘッダーはこのページの上にある</span>
      <div class="grid">
        <Panel>
          <h3>ページの中のタブ（スマホ）</h3>
          <div class="demo column">
            <PageTabs
              label="ゲームページ"
              idPrefix="dev-tabs"
              bind:value={tab}
              tabs={[
                { value: "play", label: "対局" },
                { value: "rules", label: "ルール" },
                { value: "ranking", label: "ランキング" },
                { value: "posts", label: "掲示板" },
              ]}
            />
            <div
              id="dev-tabs-panel-{tab}"
              role="tabpanel"
              aria-labelledby="dev-tabs-tab-{tab}"
              class="label"
            >
              選んでいるタブ: {tab}
            </div>
          </div>
        </Panel>
        <Panel>
          <h3>下に固定する帯（スマホ）</h3>
          <div class="demo flush">
            <BottomBar>
              <IconButton icon="bell" label="通知" />
              <Button block>エントリーする</Button>
            </BottomBar>
          </div>
        </Panel>
        <Panel>
          <h3>下から出るシート・真ん中のダイアログ</h3>
          <div class="demo">
            <Button variant="outline" size="sm" onclick={() => (sheetOpen = true)}>シート</Button>
            <Button variant="outline" size="sm" onclick={() => (dialogOpen = true)}>
              ダイアログ
            </Button>
          </div>
        </Panel>
      </div>
    </section>
  </div>
</PageContainer>

<Modal bind:open={sheetOpen} title="チャット" placement="sheet">
  <TextField shape="pill" placeholder="メッセージ（100文字まで）" aria-label="メッセージ" />
</Modal>
<Modal bind:open={dialogOpen} title="投了しますか？">
  <p class="label">投了すると、この対局は負けになります。</p>
  {#snippet actions()}
    <Button variant="outline" size="sm" onclick={() => (dialogOpen = false)}>やめる</Button>
    <Button variant="danger" size="sm" onclick={() => (dialogOpen = false)}>投了する</Button>
  {/snippet}
</Modal>

<style>
  .page {
    display: flex;
    flex-direction: column;
    gap: 44px;
    padding-block: var(--tb-space-7);
  }
  .intro h1 {
    margin: 0;
    font-size: 38px;
    font-weight: 900;
  }
  .intro p {
    margin: 0;
    color: var(--tb-color-ink-muted);
  }
  .sec {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .sec > h2 {
    margin: 0;
    padding-bottom: var(--tb-space-2);
    border-bottom: 2px solid var(--tb-color-line);
    font-size: 24px;
    font-weight: 900;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
  }
  .grid > :global(.wide) {
    grid-column: span 2;
  }
  @media (max-width: 1100px) {
    .grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .grid > :global(.wide) {
      grid-column: auto;
    }
  }
  .grid > :global(*) {
    display: flex;
    flex-direction: column;
    gap: var(--tb-space-3);
  }
  h3 {
    margin: 0;
    font-size: 16px;
    font-weight: 900;
  }
  .demo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding: 14px;
    border-radius: var(--tb-radius-tile);
    background: var(--tb-color-bg);
  }
  .demo.dark {
    background: var(--tb-color-felt);
  }
  .demo.column {
    flex-direction: column;
    align-items: stretch;
  }
  .demo.top {
    align-items: flex-start;
  }
  .demo.flush {
    padding: 0;
    overflow: hidden;
  }
  .demo.flush > :global(*) {
    flex: 1;
  }
  .demo :global(.stretch) {
    flex: 1;
    min-height: 80px;
  }
  .label {
    font-size: 11px;
    font-weight: 700;
    color: var(--tb-color-ink-muted);
  }
  .swatches {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: var(--tb-space-3);
  }
  .swatch {
    overflow: hidden;
    border-radius: var(--tb-radius-filter);
    background: var(--tb-color-surface);
    box-shadow: inset 0 0 0 1px var(--tb-color-line);
  }
  .chip-color {
    display: block;
    height: 56px;
    box-shadow: inset 0 -1px 0 var(--tb-color-line);
  }
  .swatch-text {
    display: flex;
    flex-direction: column;
    padding: 10px 12px;
    font-size: 12px;
    line-height: 1.45;
    color: var(--tb-color-ink-muted);
  }
  .swatch-text strong {
    font-size: 13px;
    color: var(--tb-color-ink);
  }
  .swatch-text code {
    font-family: var(--tb-font-number);
    font-size: 11px;
    overflow-wrap: anywhere;
  }
  .type {
    display: grid;
    grid-template-columns: 110px minmax(0, 1fr);
    align-items: baseline;
    gap: 10px 16px;
    margin: 0;
  }
  .type dt {
    font-size: 12px;
    color: var(--tb-color-ink-muted);
  }
  .type dd {
    margin: 0;
  }
  .display {
    font-size: var(--tb-text-display);
    font-weight: 900;
    line-height: 1.2;
  }
  .h1 {
    font-size: var(--tb-text-h1);
    font-weight: 900;
  }
  .h2 {
    font-size: var(--tb-text-h2);
    font-weight: 700;
  }
  .small {
    font-size: var(--tb-text-small);
  }
  .number {
    font-size: 28px;
  }
  .range {
    width: 100%;
    accent-color: var(--tb-color-primary);
  }
  .games {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
  }
  @media (max-width: 860px) {
    .games {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
  }
  .icon-sample {
    display: inline-flex;
    align-items: center;
    gap: var(--tb-space-2);
    margin-right: var(--tb-space-3);
    font-size: 13px;
    font-weight: 700;
  }
  .sec > :global(.header-sample) {
    overflow: hidden;
  }
  .card-box {
    width: 180px;
  }
</style>
