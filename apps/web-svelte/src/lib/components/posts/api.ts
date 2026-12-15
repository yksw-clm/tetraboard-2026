import {
  boardAuthorUsernameHeader,
  boardPostResultSchema,
  boardReplyResultSchema,
  type BoardPostInput,
  boardTimelineSchema,
  boardDetailSchema,
  boardRepliesSchema,
  boardLikeResultSchema,
  scanBoardLinks,
  type BoardReportReason,
  type BoardReply,
} from "@tetraboard/protocol/board";
import type { GameId } from "@tetraboard/protocol/games";
import { BoardRequestError } from "./requestError.ts";

type Requester = (path: string, init: RequestInit) => Promise<Response>;
export function boardApi(
  origin: string,
  request: Requester = (path, init) => fetch(path, { cache: "no-store", ...init }),
) {
  async function send(path: string, init: RequestInit, fallback: string) {
    const response = await request("/api" + path, init);
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
      throw new BoardRequestError(
        response.status,
        typeof body?.message === "string" ? body.message : fallback,
      );
    }
    return response;
  }
  async function entries(path: string, signal: AbortSignal, query: Record<string, string> = {}) {
    const search = new URLSearchParams({ includeAttachments: "1", ...query });
    const response = await send(
      path + "?" + search,
      { headers: { [boardAuthorUsernameHeader]: "1" }, signal },
      "投稿を取得できませんでした。",
    );
    return response.json();
  }
  function links<T extends BoardReply>(entry: T) {
    return {
      ...entry,
      links: scanBoardLinks(entry.text, origin).filter((item) => item.link !== null),
    };
  }
  async function create(path: string, input: BoardPostInput, signal: AbortSignal, label: string) {
    const response = await send(
      path + "?includeAttachments=1",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", [boardAuthorUsernameHeader]: "1" },
        body: JSON.stringify(input),
        signal,
      },
      label + "を送信できませんでした。",
    );
    return response.json();
  }
  const postPath = (id: string | number) => "/posts/" + encodeURIComponent(id);
  return {
    async post(game: GameId, input: BoardPostInput, signal: AbortSignal) {
      const { post, availableAtMs } = boardPostResultSchema.parse(
        await create("/games/" + game + "/posts", input, signal, "投稿"),
      );
      return { post: post && links(post), availableAtMs };
    },
    async reply(id: string, input: BoardPostInput, signal: AbortSignal) {
      const { reply } = boardReplyResultSchema.parse(
        await create(postPath(id) + "/replies", input, signal, "返信"),
      );
      return reply && links(reply);
    },
    async timeline(game: GameId | null, signal: AbortSignal, before?: string) {
      const data = boardTimelineSchema.parse(
        await entries(
          game ? "/games/" + game + "/posts" : "/posts",
          signal,
          before ? { before } : undefined,
        ),
      );
      return {
        ...data,
        posts: data.posts.map((post) => (post.status === "published" ? links(post) : post)),
      };
    },
    async detail(id: string | number, signal: AbortSignal) {
      const data = boardDetailSchema.parse(
        await entries(postPath(id), signal, { includeIndexable: "1" }),
      );
      return {
        ...data,
        post: data.post.status === "published" ? links(data.post) : data.post,
        replies: data.replies.map(links),
      };
    },
    async replies(id: string, signal: AbortSignal, after: string) {
      const data = boardRepliesSchema.parse(
        await entries(postPath(id) + "/replies", signal, { after }),
      );
      return { ...data, replies: data.replies.map(links) };
    },
    async like(item: BoardReply, signal: AbortSignal) {
      const response = await send(
        postPath(item.id) + "/like",
        { method: item.liked ? "DELETE" : "PUT", signal },
        "いいねを更新できませんでした。",
      );
      return boardLikeResultSchema.parse(await response.json());
    },
    async report(id: string, reason: BoardReportReason, signal: AbortSignal) {
      const fallback = "通報できませんでした。";
      const response = await send(
        postPath(id) + "/reports",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason }),
          signal,
        },
        fallback,
      );
      const result = (await response.json()) as { message?: unknown } | null;
      if (typeof result?.message !== "string") throw new Error(fallback);
      return result.message;
    },
    async remove(id: string, type: string, signal: AbortSignal) {
      await send(postPath(id), { method: "DELETE", signal }, type + "を削除できませんでした。");
    },
  };
}
export type Api = ReturnType<typeof boardApi>;
export type Timeline = Awaited<ReturnType<Api["timeline"]>>;
export type Detail = Awaited<ReturnType<Api["detail"]>>;
export type Entry = Detail["post"] | Detail["replies"][number];
