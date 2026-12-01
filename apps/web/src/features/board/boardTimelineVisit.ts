import type { BoardAttachment, BoardPost } from "@tetraboard/protocol/board";
import type { GameId } from "@tetraboard/protocol/games";
import type { Location } from "react-router";
import { useSyncExternalStore } from "react";
import { createUuid } from "../../shared/createUuid";
import type { BoardSubmission } from "./BoardComposer";
import { readDetailOrMissing, type readTimeline } from "./boardApi";

type BoardTimeline = Awaited<ReturnType<typeof readTimeline>>;
type DeletedPost = Extract<BoardPost, { status: "deleted" }>;
type TimelineDeletions = ReadonlyMap<string, DeletedPost>;
export type BoardPostRemoval = Promise<Awaited<ReturnType<typeof readDetailOrMissing>> | undefined>;
type AttachmentOwner = { scope: string; id: string };
type Visit = {
  scope: string;
  entryKey: string;
  to: Pick<Location, "pathname" | "search" | "hash">;
  attachmentOwner?: AttachmentOwner;
  draft?: TimelineDraft;
  scrollY: number;
  data: BoardTimeline;
  deletions: TimelineDeletions;
};

let savedDraft: TimelineDraft | undefined;
const sentDrafts = new Set<string>();
const visits = new Map<string, Visit>();
const noDeletions: TimelineDeletions = new Map();
const deletionListeners = new Set<() => void>();

function subscribeToDeletions(listener: () => void) {
  deletionListeners.add(listener);
  return () => {
    deletionListeners.delete(listener);
  };
}

export function useTimelineDeletions(visit?: Visit) {
  return useSyncExternalStore(subscribeToDeletions, () => visit?.deletions ?? noDeletions);
}

export function applyTimelineDeletions(posts: BoardPost[], deletions: TimelineDeletions) {
  return deletions.size ? posts.map((post) => deletions.get(post.id) ?? post) : posts;
}

export function hiddenBoardPost({ id, publicNumber, gameId, postedAtMs }: BoardPost): DeletedPost {
  return { id, publicNumber, gameId, postedAtMs, replyCount: 0, status: "deleted" };
}

class TimelineDraft {
  private id = createUuid();
  private submission: BoardSubmission | null = null;
  attachment: BoardAttachment | null;

  readonly scope: string;
  private entryKey: string;
  text: string;
  game: GameId;

  constructor(
    scope: string,
    entryKey: string,
    text: string,
    game: GameId,
    attachment: BoardAttachment | null,
  ) {
    this.scope = scope;
    this.entryKey = entryKey;
    this.text = text;
    this.game = game;
    this.attachment = attachment;
  }

  matches(scope: string, entryKey: string, resume: boolean) {
    return (
      this.scope === scope && (resume || (entryKey !== "default" && this.entryKey === entryKey))
    );
  }

  owner(): AttachmentOwner {
    return { scope: this.scope, id: this.id };
  }

  updateAttachment(attachment: BoardAttachment | null, entryKey: string) {
    if (
      this.attachment?.matchId !== attachment?.matchId ||
      this.attachment?.position !== attachment?.position
    )
      this.submission = null;
    this.attachment = attachment;
    this.entryKey = entryKey;
  }

  changeText(text: string) {
    this.text = text;
  }

  changeGame(game: GameId) {
    if (game !== this.game) this.submission = null;
    this.game = game;
  }

  getSubmission = () => this.submission;
  setSubmission = (value: BoardSubmission | null) => {
    this.submission = value;
  };

  finish(requestId: string) {
    if (this.submission?.id !== requestId) return;
    sentDrafts.add(this.id);
    if (savedDraft === this) savedDraft = undefined;
    this.id = createUuid();
    this.text = "";
    this.attachment = null;
    this.submission = null;
  }
}

export function openTimelineDraft(
  scope: string,
  entryKey: string,
  game: GameId,
  resume: boolean,
  text?: string,
  attachment?: BoardAttachment,
) {
  if (text === undefined && savedDraft?.matches(scope, entryKey, resume)) return savedDraft;
  return new TimelineDraft(scope, entryKey, text ?? "", game, attachment ?? null);
}

export function rememberTimelineDraft(
  draft: TimelineDraft,
  attachment: BoardAttachment | null,
  entryKey: string,
) {
  draft.updateAttachment(attachment, entryKey);
  savedDraft = draft;
}

export function isStaleTimelineAttachment(owner: AttachmentOwner | undefined, scope: string) {
  return owner !== undefined && (owner.scope !== scope || sentDrafts.has(owner.id));
}

export function rememberTimelineVisit(
  scope: string,
  location: Location,
  data: BoardTimeline,
  attachmentOwner?: AttachmentOwner,
  draft?: TimelineDraft,
) {
  const { key, pathname, search, hash } = location;
  const deletions = readTimelineVisit(scope, key)?.deletions ?? noDeletions;
  visits.delete(key);
  visits.set(key, {
    scope,
    entryKey: key,
    to: { pathname, search, hash },
    attachmentOwner,
    draft,
    scrollY: window.scrollY,
    data: { ...data, posts: applyTimelineDeletions(data.posts, deletions) },
    deletions,
  });
  // 投稿詳細を何度開いても、保持するタイムラインの数には上限を設けます。
  if (visits.size > 8) visits.delete(visits.keys().next().value!);
}

export function readTimelineVisit(scope: string, key: unknown) {
  const visit = typeof key === "string" ? visits.get(key) : undefined;
  return visit?.scope === scope ? visit : undefined;
}

export function updateTimelineVisitData(scope: string, entryKey: string, data: BoardTimeline) {
  const visit = readTimelineVisit(scope, entryKey);
  if (visit) visit.data = { ...data, posts: applyTimelineDeletions(data.posts, visit.deletions) };
}

export function timelineVisitState(visit: Visit) {
  return {
    restoreBoardTimeline: visit.entryKey,
    boardDraftAttachment: visit.attachmentOwner,
  };
}

export function syncTimelineVisit(
  visit: Visit | undefined,
  postNumber: number,
  post: BoardPost | null,
  expectedDeletion?: DeletedPost,
) {
  // 削除を確認した投稿は、履歴にあるすべての一覧に反映します。
  const targets = post?.status === "published" ? (visit ? [visit] : []) : visits.values();
  let notify = false;
  for (const target of targets) {
    const { posts } = target.data;
    const index = posts.findIndex((item) => item.publicNumber === postNumber);
    const current = posts[index];
    if (!current || (expectedDeletion && target.deletions.get(current.id) !== expectedDeletion))
      continue;
    const next = posts.slice();
    if (post?.status === "published") {
      if (current.status !== "published") continue;
      next[index] = {
        ...current,
        liked: post.liked,
        likeCount: post.likeCount,
        replyCount: post.replyCount,
      };
    } else {
      const deleted = post ?? hiddenBoardPost(current);
      target.deletions = new Map(target.deletions).set(current.id, deleted);
      next[index] = deleted;
      notify = true;
    }
    target.data = { ...target.data, posts: next };
  }
  if (notify) for (const listener of deletionListeners) listener();
  return notify;
}

export function confirmBoardPostRemoval(
  post: BoardPost,
  detailId: number | string,
  needsDetail: boolean,
): BoardPostRemoval | undefined {
  // 削除成功後は履歴から本文を除き、枠の表示は Worker の詳細応答で決めます。
  const { publicNumber } = post;
  const hidden = hiddenBoardPost(post);
  const cached = syncTimelineVisit(undefined, publicNumber, hidden);
  if (!cached && !needsDetail) return;
  // 履歴への反映は削除元の画面を離れた後も続けます。
  const signal = AbortSignal.timeout(10_000);
  return readDetailOrMissing(detailId, signal).then(
    (detail) => {
      if (
        signal.aborted ||
        (detail && (detail.post.status !== "deleted" || detail.post.publicNumber !== publicNumber))
      )
        return undefined;
      syncTimelineVisit(undefined, publicNumber, detail?.post ?? null, hidden);
      return detail;
    },
    () => undefined,
  );
}
