import type { GameId } from "@tetraboard/protocol/games";
import type { Detail, Timeline } from "./api.ts";
import { createUuid } from "../../client/createUuid.ts";

type Post = Detail["post"];
type Check = { failed: boolean; retry: () => void };
export class Visit {
  readonly key = createUuid();
  draft?: import("./draft.svelte.ts").Draft;
  scroll = 0;
  url = "";
  data = $state.raw<Timeline>();
  checks = $state.raw(new Map<number, Check>());
  constructor(
    readonly game: GameId | null,
    readonly viewer: string,
  ) {}
  remember(url: string) {
    this.url = url;
    this.scroll = window.scrollY;
    visits.delete(this.key);
    visits.set(this.key, this);
    if (visits.size > 8) visits.delete(visits.keys().next().value!);
    return this.key;
  }
  update(number: number, post: Post | null, check?: Check) {
    if (!this.data?.posts.some((p) => p.publicNumber === number)) return;
    const checks = new Map(this.checks);
    if (check) checks.set(number, check);
    else checks.delete(number);
    this.checks = checks;
    this.data = {
      ...this.data,
      posts: this.data.posts.flatMap((p): Post[] => {
        if (p.publicNumber !== number) return [p];
        if (!post) return [];
        if (post.status === "deleted") return [post];
        return p.status === "published"
          ? [{ ...p, likeCount: post.likeCount, liked: post.liked, replyCount: post.replyCount }]
          : [p];
      }),
    };
  }
}

// 本文は履歴やストレージに書かず、タブ内の直近 8 件だけを保持します。
const visits = new Map<string, Visit>();
export function lookup(key: string | undefined, viewer: string) {
  const visit = key ? visits.get(key) : undefined;
  return visit?.viewer === viewer ? visit : undefined;
}
export function syncVisits(number: number, post: Post | null, current?: Visit, check?: Check) {
  if (post?.status === "published") {
    current?.update(number, post);
    return;
  }
  const targets = new Set(visits.values());
  if (current) targets.add(current);
  for (const visit of targets) visit.update(number, post, check);
}
