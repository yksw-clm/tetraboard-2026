import type { BoardPostInput } from "@tetraboard/protocol/board";
import type { Api } from "./api.ts";
import type { Board } from "./board.svelte.ts";
import type { Draft } from "./draft.svelte.ts";

export async function submitEntry(
  board: Board,
  draft: Draft,
  api: Api,
  signal: AbortSignal,
  input: BoardPostInput,
) {
  if (board.detail) {
    const reply = await api.reply(board.detail.post.id, input, signal);
    signal.throwIfAborted();
    await board.reconcile(api, signal, reply);
    return;
  }
  const { post, availableAtMs } = await api.post(draft.game, input, signal);
  signal.throwIfAborted();
  const current = board.timeline!;
  const exists = post && current.posts.some((item) => item.id === post.id);
  const first = current.posts[0];
  if (!post || (!exists && first && post.postedAtMs < first.postedAtMs)) {
    try {
      const next = await api.timeline(board.game, signal);
      signal.throwIfAborted();
      board.visit.data = next;
      board.failure = undefined;
    } catch {
      if (board.current) board.failure = "refresh";
    }
    return;
  }
  board.visit.data = {
    ...current,
    availableAtMs,
    serverTimeMs: Math.max(current.serverTimeMs, post.postedAtMs),
    posts: exists
      ? current.posts.map((item) => (item.id === post.id ? post : item))
      : [post, ...current.posts].sort(
          (a, b) => b.postedAtMs - a.postedAtMs || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
        ),
  };
}
