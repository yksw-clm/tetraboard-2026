import { BoardRequestError } from "./requestError.ts";
import type { BoardReply, BoardPost } from "@tetraboard/protocol/board";
import type { GameId } from "@tetraboard/protocol/games";
import { session, latestSessionCheck } from "../../client/session.svelte.ts";
import type { Api, Timeline, Detail } from "./api.ts";
import { Visit, syncVisits } from "./visits.svelte.ts";
import { createBoardMedia } from "./media.ts";

export function viewerKey() {
  const state = session.current;
  if (state.status !== "signed-in") return state.status;
  const u = state.user;
  return JSON.stringify([
    u.profileId ?? u.username,
    u.isGuest,
    u.profileCompleted,
    u.viewerRef,
    u.entryRef,
  ]);
}
function append<T extends { id: string }>(items: T[], extra: T[]) {
  const ids = new Set(items.map((p) => p.id));
  return [
    ...items,
    ...extra.filter((p) => {
      if (ids.has(p.id)) return false;
      ids.add(p.id);
      return true;
    }),
  ];
}
function merge(a: Detail["replies"], b: Detail["replies"]) {
  return append(a, b).sort(
    (a, b) => a.postedAtMs - b.postedAtMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
type Operation = "refresh" | "initial" | "more" | "sync";
type Post = Detail["post"];
type Like = Pick<BoardReply, "liked" | "likeCount">;
export class Board {
  readonly media = createBoardMedia();
  readonly lifetime = new AbortController();
  readonly visit: Visit;
  detail = $state.raw<Detail>();
  first = $state.raw<Detail>();
  pending = $state<Operation | "write" | "retry" | null>("initial");
  failure = $state<Operation>();
  missing = $state(false);
  removing = $state(false);
  private removedReplies = new Set<string>();
  private api?: Api;

  constructor(
    readonly game: GameId | null,
    readonly number: number | null,
    initial: Timeline | Detail | null,
    readonly viewer: string,
    readonly source: Visit | undefined,
    readonly leave: (game: GameId) => void,
  ) {
    this.visit = number === null && source?.game === game ? source : new Visit(game, viewer);
    if (initial && "post" in initial) this.detail = this.first = initial;
    else if (initial && !this.visit.data) this.visit.data = initial;
  }
  destroy() {
    this.lifetime.abort();
    this.media.cancel();
  }
  get busy() {
    return !!this.pending || session.current.status === "loading";
  }
  get current() {
    return !this.lifetime.signal.aborted && viewerKey() === this.viewer;
  }
  get timeline() {
    return this.visit.data;
  }
  get cursor() {
    return this.detail?.nextCursor ?? this.timeline?.nextCursor;
  }
  signal() {
    return AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(10000)]);
  }
  async start() {
    if (this.viewer === "loading") return;
    this.pending = null;
    if (this.visit === this.source && this.timeline) return;
    await this.read("initial");
  }
  async read(action: Operation, retry = false) {
    if (this.pending) return;
    this.pending = retry ? "retry" : action;
    const signal = this.signal();
    try {
      const { boardApi } = await import("./api.ts");
      const api = (this.api ??= boardApi(window.location.origin));
      if (action === "sync") {
        await this.reconcile(api, signal);
        return;
      }
      const cursor = action === "more" ? this.cursor : null;
      if (this.number === null) {
        const next = await api.timeline(this.game, signal, cursor ?? undefined);
        signal.throwIfAborted();
        for (const post of next.posts)
          if (post.status === "deleted") syncVisits(post.publicNumber, post, this.visit);
        this.visit.data =
          cursor && this.timeline
            ? { ...next, posts: append(this.timeline.posts, next.posts) }
            : next;
      } else if (cursor && this.detail) {
        const next = await api.replies(this.detail.post.id, signal, cursor);
        signal.throwIfAborted();
        this.detail = {
          ...this.detail,
          nextCursor: next.nextCursor,
          replies: merge(this.detail.replies, next.replies),
        };
      } else {
        const next = await api.detail(this.number, signal);
        signal.throwIfAborted();
        this.first = this.detail = next;
        syncVisits(this.number, next.post, this.source);
      }
      if (this.failure !== "sync") this.failure = undefined;
    } catch (error) {
      if (!this.current) return;
      if (this.number !== null && error instanceof BoardRequestError && error.status === 404) {
        syncVisits(this.number, null);
        this.missing = true;
        this.first = undefined;
      } else if (this.failure !== "sync") {
        this.failure = action;
        if (action === "initial") {
          if (this.number !== null) this.detail = undefined;
          else this.visit.data = undefined;
        }
      }
    } finally {
      this.pending = null;
    }
  }
  async write(operation: (api: Api, signal: AbortSignal) => Promise<void>) {
    if (this.busy || !this.current || session.current.status === "error") return;
    this.pending = "write";
    const signal = this.signal();
    try {
      const check = latestSessionCheck();
      if (check?.pending && !(await check.promise)) return;
      if (!this.current || signal.aborted) return;
      const { boardApi } = await import("./api.ts");
      if (signal.aborted || !this.current) return;
      await operation((this.api ??= boardApi(window.location.origin)), signal);
    } finally {
      this.pending = null;
    }
  }
  like(id: string, like: Like) {
    function update(p: Post): Post {
      return p.id === id && p.status === "published" ? { ...p, ...like } : p;
    }
    if (this.timeline)
      this.visit.data = { ...this.timeline, posts: this.timeline.posts.map(update) };
    if (this.detail) {
      const post = update(this.detail.post);
      this.detail = {
        ...this.detail,
        post,
        replies: this.detail.replies.map((r) => (r.id === id ? { ...r, ...like } : r)),
      };
      if (post.id === id) syncVisits(post.publicNumber, post, this.source);
    }
  }
  async removed(item: BoardReply | BoardPost, api: Api, signal: AbortSignal) {
    if ("status" in item) {
      const { id, publicNumber, gameId, postedAtMs } = item;
      const hidden = {
        id,
        publicNumber,
        gameId,
        postedAtMs,
        status: "deleted" as const,
        replyCount: 0,
      };
      if (this.detail) {
        this.removing = true;
        this.first = undefined;
        this.detail = {
          ...this.detail,
          post: hidden,
          replies: [],
          nextCursor: null,
          indexable: false,
        };
      }
      // 削除後の枠の有無は、一覧を離れても詳細 API で確かめます。
      const verify = async () => {
        const retry = () => void verify();
        syncVisits(publicNumber, hidden, this.visit, { failed: false, retry });
        try {
          const next = await api.detail(this.number ?? id, AbortSignal.timeout(10000));
          if (
            next.post.status !== "deleted" ||
            next.post.id !== id ||
            next.post.publicNumber !== publicNumber
          )
            throw new Error();
          syncVisits(publicNumber, next.post, this.visit);
          return next;
        } catch (error) {
          if (error instanceof BoardRequestError && error.status === 404) {
            syncVisits(publicNumber, null, this.visit);
            return null;
          }
          syncVisits(publicNumber, hidden, this.visit, { failed: true, retry });
          return undefined;
        }
      };
      const next = await verify();
      if (!this.current || !this.detail) return;
      if (next === undefined) this.failure = "sync";
      else if (next === null) this.leave(gameId);
      else {
        this.removing = false;
        this.first = this.detail = next;
        this.failure = undefined;
      }
    } else {
      this.removedReplies.add(item.id);
      await this.reconcile(api, signal);
    }
  }
  async reconcile(api: Api, signal: AbortSignal, reply?: Detail["replies"][number] | null) {
    if (!this.detail || !this.number) return;
    const { post, replies, nextCursor } = this.detail;
    if (this.removing) {
      await this.removed(post, api, signal);
      return;
    }
    try {
      const next = await api.detail(this.number, signal);
      signal.throwIfAborted();
      if (
        !this.current ||
        next.post.id !== post.id ||
        (post.status === "deleted" && next.post.status !== "deleted")
      )
        throw new Error();
      syncVisits(this.number, next.post, this.source);
      this.first = next;
      this.detail =
        next.post.status === "deleted"
          ? next
          : {
              ...next,
              nextCursor,
              replies: merge(next.replies, reply ? [...replies, reply] : replies).filter(
                (r) => !this.removedReplies.has(r.id),
              ),
            };
      this.removedReplies.clear();
      this.failure = undefined;
    } catch (error) {
      if (!this.current) return;
      if (error instanceof BoardRequestError && error.status === 404) {
        syncVisits(this.number, null);
        this.first = undefined;
        this.leave(post.gameId);
      } else {
        if (reply) this.detail = { ...this.detail, replies: merge(replies, [reply]) };
        this.failure = "sync";
      }
    }
  }
}
