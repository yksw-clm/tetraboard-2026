import { onDestroy } from "svelte";
import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
import {
  getAccountStatsContract,
  getFourShogiFormationStatsContract,
  listMatchesContract,
  type RoomMode,
  type MatchHistoryFilter,
} from "@tetraboard/protocol";
import { session, loadSession, latestSessionCheck } from "../../client/session.svelte.ts";

function ownerId() {
  const current = session.current;
  return current.status === "signed-in"
    ? (current.user.profileId ?? current.user.username)
    : undefined;
}

async function request(path: string, signal: AbortSignal) {
  const read = () =>
    fetch("/api" + path, { signal, cache: "no-store", credentials: "same-origin" });
  const owner = ownerId();
  const started = latestSessionCheck();
  let response = await read();
  if (response.status === 401 && !signal.aborted) {
    if (!owner || owner !== ownerId()) throw new Error();
    // 同時に取得した別の戦績や棋譜が始めた確認は、すでに完了していても共有する。
    const current = latestSessionCheck();
    if (current === started && !current?.pending) void loadSession(fetch, true);
    const confirmed = await latestSessionCheck()?.promise;
    signal.throwIfAborted();
    if (!confirmed || owner !== ownerId()) throw new Error();
    response = await read();
  }
  if (!response.ok) throw new Error();
  return response.json();
}

type Action = "initial" | "retry" | "refresh" | "more";
class RecordRequest<T> {
  data = $state.raw<T>();
  pending = $state<Action>();
  error = $state<"more" | "first">();
  constructor(private read: (previous?: T) => Promise<T>) {}
  async load(action: Action = "initial") {
    if (this.pending || (action === "initial" && (this.data || this.error))) return;
    const more = action === "more" || (action === "retry" && this.error === "more");
    this.pending = action;
    if (action !== "retry") this.error = undefined;
    try {
      this.data = await this.read(more ? this.data : undefined);
      this.error = undefined;
    } catch {
      this.error = more ? "more" : "first";
    } finally {
      this.pending = undefined;
    }
  }
}

type History = ReturnType<typeof listMatchesContract.response.parse>;
export function createRecords() {
  const controller = new AbortController();
  onDestroy(() => controller.abort());
  const { signal } = controller;
  const stats = new Map<
    GameId,
    RecordRequest<ReturnType<typeof getAccountStatsContract.response.parse>>
  >();
  const pages = new Map<string, RecordRequest<History>>();
  const formations = new RecordRequest(async () => {
    const contract = getFourShogiFormationStatsContract;
    const result = contract.response.parse(await request(contract.path, signal));
    const { formationCatalog } = await import("@tetraboard/four-shogi/formation-catalog");
    if (result.some((entry) => !formationCatalog.some((f) => f.id === entry.id))) throw new Error();
    return result;
  });
  function statsFor(game: GameId) {
    let current = stats.get(game);
    if (!current) {
      current = new RecordRequest(async () => {
        const contract = getAccountStatsContract;
        const result = contract.response.parse(
          await request(contract.path + (game === "four-reversi" ? "" : "?game=" + game), signal),
        );
        if (
          !gameCatalog[game].hasModes
            ? !("wins" in result)
            : !("singles" in result) || (game === "four-shogi") !== "knockouts" in result.singles
        )
          throw new Error();
        return result;
      });
      stats.set(game, current);
    }
    return current;
  }
  function historyFor(game: GameId, mode: RoomMode, filter: MatchHistoryFilter) {
    const key = [game, mode, filter].join(":");
    let current = pages.get(key);
    if (!current) {
      current = new RecordRequest<History>(async (previous) => {
        const query = new URLSearchParams(gameCatalog[game].hasModes ? { mode } : {});
        query.set("includeMoveCount", "1");
        query.set("includeMatchKind", "1");
        if (game !== "four-reversi") query.set("game", game);
        if (filter !== "all") query.set("filter", filter);
        if (previous?.nextCursor) query.set("cursor", previous.nextCursor);
        const result = listMatchesContract.response.parse(
          await request(listMatchesContract.path + "?" + query, signal),
        );
        if (
          (filter !== "all" && result.filter !== filter) ||
          result.matches.some(
            (m) => m.game !== game || (gameCatalog[game].hasModes && m.mode !== mode),
          )
        )
          throw new Error();
        if (previous)
          result.matches = [
            ...previous.matches,
            ...result.matches.filter((m) => !previous.matches.some((p) => p.id === m.id)),
          ];
        return result;
      });
      pages.set(key, current);
    }
    return current;
  }
  return { statsFor, historyFor, formations };
}
export type Records = ReturnType<typeof createRecords>;
