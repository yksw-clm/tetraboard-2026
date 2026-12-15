import {
  boardAttachmentSchema,
  boardTextSchema,
  type BoardAttachment,
} from "@tetraboard/protocol/board-draft";
import { isGameId, type GameId } from "@tetraboard/protocol/games";
import { lastLobbyGame } from "../../client/lastLobbyGame.ts";
import { createUuid } from "../../client/createUuid.ts";
import { readBoardAttachmentSearch } from "./boardAttachmentSearch.ts";
import type { Board } from "./board.svelte.ts";

export type BoardDraft =
  | { kind: "reply"; text: string }
  | { kind: "post"; text: string; game?: GameId; attachment?: BoardAttachment };
export const returnKey = "tetraboard:registration-return";
const lifetime = 3600000;
export function parseDraft(value: unknown, url: URL, board: Board): BoardDraft | undefined {
  if (!value || typeof value !== "object") return;
  const { path, createdAt, oauthStarted, boardDraft: draft } = value as Record<string, unknown>;
  if (
    path !== url.pathname + url.search ||
    typeof createdAt !== "number" ||
    !Number.isFinite(createdAt) ||
    createdAt > Date.now() ||
    Date.now() - createdAt >= lifetime ||
    typeof oauthStarted !== "boolean" ||
    !draft ||
    typeof draft !== "object"
  )
    return;
  const { kind, text, game, attachment } = draft as Record<string, unknown>;
  if (typeof text !== "string" || !boardTextSchema.safeParse(text).success) return;
  if (board.number !== null || board.game) {
    if (
      game !== undefined ||
      attachment !== undefined ||
      (url.search &&
        (!board.game ||
          !/^\?match=[0-9a-fA-F-]+&position=\d+$/.test(url.search) ||
          !readBoardAttachmentSearch(url.searchParams)))
    )
      return;
    const expected = board.game ? "post" : "reply";
    if (kind === expected) return { kind: expected, text };
  } else if (kind === "post" && isGameId(game) && !url.search) {
    const parsed = boardAttachmentSchema.optional().safeParse(attachment);
    if (parsed.success) return { kind, text, game, attachment: parsed.data };
  }
  return;
}
export function takeStoredDraft(url: URL, board: Board) {
  try {
    const record = JSON.parse(sessionStorage.getItem(returnKey) ?? "null");
    if (!record?.boardDraft) return;
    if (Date.now() - record.createdAt >= lifetime) {
      sessionStorage.removeItem(returnKey);
      return;
    }
    if (!record.oauthStarted) return;
    const result = parseDraft(record, url, board);
    if (result) sessionStorage.removeItem(returnKey);
    return result;
  } catch {
    return;
  }
}
export class Draft {
  text = $state("");
  game = $state<GameId>(lastLobbyGame.getSnapshot());
  attachment = $state.raw<BoardAttachment | null>(null);
  requestId?: string;
  id = createUuid();
  constructor(
    readonly viewer: string,
    game: GameId | null,
    initial?: BoardDraft,
  ) {
    this.text = initial?.text ?? "";
    this.game = game ?? (initial?.kind === "post" ? initial.game : undefined) ?? this.game;
    if (initial?.kind === "post") this.attachment = initial.attachment ?? null;
  }
  changeAttachment(value: BoardAttachment | null) {
    if (
      this.attachment?.matchId !== value?.matchId ||
      this.attachment?.position !== value?.position
    )
      this.requestId = undefined;
    this.attachment = value;
  }
  finish() {
    if (this.attachment) sent.add(this.id);
    this.id = createUuid();
    this.text = "";
    this.attachment = null;
    this.requestId = undefined;
    if (mobileDraft === this) mobileDraft = undefined;
  }
}
const sent = new Set<string>();
let mobileDraft: Draft | undefined;
export function rememberMobile(draft: Draft) {
  mobileDraft = draft;
}
export function openDraft(board: Board, initial: BoardDraft | undefined, resume: boolean) {
  if (!initial) {
    if (board.visit.draft) return board.visit.draft;
    if (resume && mobileDraft?.viewer === board.viewer && mobileDraft.game === board.game)
      return mobileDraft;
  }
  return new Draft(board.viewer, board.game, initial);
}
export function stale(owner: { viewer: string; id: string } | undefined, viewer: string) {
  return owner && (owner.viewer !== viewer || sent.has(owner.id));
}
