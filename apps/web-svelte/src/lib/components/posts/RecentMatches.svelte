<script lang="ts">
  import { onDestroy } from "svelte";
  import { listMatchesContract, type MatchSummary, type RoomMode } from "@tetraboard/protocol";
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import { formatMatchDate } from "../matches/matchDatePresentation.ts";
  import Button from "../ui/Button.svelte";
  let { game, mode, select }: { game: GameId; mode: RoomMode; select: (id: string) => void } =
    $props();
  const controller = new AbortController();
  onDestroy(() => controller.abort());
  type Page = { matches?: MatchSummary[]; error?: boolean; loading?: boolean };
  let pages = $state<Partial<Record<RoomMode, Page>>>({});
  const page = $derived(pages[mode]);
  $effect(() => {
    if (!page) void load(game, mode);
  });
  async function load(game: GameId, mode: RoomMode) {
    const hasModes = gameCatalog[game].hasModes;
    const query = new URLSearchParams(hasModes ? { mode } : {});
    query.set("includeMoveCount", "1");
    query.set("includeMatchKind", "1");
    if (game !== "four-reversi") query.set("game", game);
    pages[mode] = { ...pages[mode], loading: true };
    try {
      const response = await fetch("/api" + listMatchesContract.path + "?" + query, {
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      if (!response.ok) throw new Error();
      const { matches } = listMatchesContract.response.parse(await response.json());
      if (matches.some((m) => m.game !== game || (hasModes && m.mode !== mode))) throw new Error();
      pages[mode] = { matches };
    } catch {
      pages[mode] = { error: true };
    }
  }
</script>

{#if page?.error}
  <div class="grid justify-items-start gap-2">
    <p role="alert" class="m-0 text-sm text-danger">対局履歴を取得できませんでした。</p>
    <Button appearance="secondary" pending={page.loading} onclick={() => load(game, mode)}>
      再試行
    </Button>
  </div>
{:else if !page?.matches}
  <p role="status" class="m-0 text-sm text-muted">対局履歴を読み込んでいます…</p>
{:else if !page.matches.length}
  <p class="m-0 text-sm text-muted">まだ対局履歴がありません。</p>
{:else}
  <ul class="m-0 grid list-none gap-2 p-0">
    {#each page.matches as match (match.id)}
      <li>
        <Button
          appearance="secondary"
          class="grid! min-h-11 w-full justify-items-start gap-1 whitespace-normal! text-left"
          onclick={() => select(match.id)}
        >
          <span class="wrap-anywhere">{match.participants.map((p) => p.name).join("・")}</span>
          <span class="text-xs font-normal text-muted">
            <time datetime={new Date(match.startedAtMs).toISOString()}>
              {formatMatchDate(match.startedAtMs)}
            </time>・{match.participants.some((p) => p.kind === "cpu")
              ? "CPUあり"
              : "対人戦"}{match.moveCount !== undefined ? "・" + match.moveCount + "手" : ""}
          </span>
        </Button>
      </li>
    {/each}
  </ul>
{/if}
