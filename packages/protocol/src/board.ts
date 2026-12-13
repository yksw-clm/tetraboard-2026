import { z } from "zod";
import { usernameSchema } from "./accounts";
import { boardPostIdSchema, boardPostNumberSchema } from "./boardIds";
import { boardAttachmentSchema, boardTextSchema } from "./boardDraft";
import { gameIdSchema } from "./gameSchemas";
import { playerProfileReferenceSchema } from "./playerProfiles";

export {
  boardAttachmentSchema,
  boardTextLength,
  boardTextLimit,
  boardTextSchema,
  type BoardAttachment,
} from "./boardDraft";
export { scanBoardLinks, type BoardLink, type BoardLinkOccurrence } from "./boardLinks";
export { boardPostIdSchema, parseBoardPostNumber } from "./boardIds";

export const boardPostInputSchema = z.strictObject({
  requestId: z.uuid(),
  text: boardTextSchema,
  attachment: boardAttachmentSchema.optional(),
});

export const boardAuthorUsernameHeader = "X-Tetraboard-Board-Author-Username";

export const boardAuthorSchema = z.strictObject({
  name: z.string(),
  avatarUrl: z.string().nullable(),
  profileTarget: playerProfileReferenceSchema.nullable(),
  username: usernameSchema.optional(),
});

const timestampSchema = z.int().nonnegative();
const countSchema = z.int().nonnegative();

export const boardReplySchema = z.strictObject({
  id: boardPostIdSchema,
  text: z.string(),
  attachment: boardAttachmentSchema.nullable().optional(),
  author: boardAuthorSchema,
  postedAtMs: timestampSchema,
  likeCount: countSchema,
  liked: z.boolean(),
  own: z.boolean(),
});

export const boardPublishedPostSchema = boardReplySchema.extend({
  status: z.literal("published"),
  publicNumber: boardPostNumberSchema,
  gameId: gameIdSchema,
  replyCount: countSchema,
});

export const boardDeletedPostSchema = z.strictObject({
  status: z.literal("deleted"),
  id: boardPostIdSchema,
  publicNumber: boardPostNumberSchema,
  gameId: gameIdSchema,
  postedAtMs: timestampSchema,
  replyCount: countSchema,
});

export const boardPostSchema = z.discriminatedUnion("status", [
  boardPublishedPostSchema,
  boardDeletedPostSchema,
]);

export const boardPostingStateSchema = z.strictObject({
  acceptingPosts: z.boolean(),
  postingStopped: z.boolean(),
  availableAtMs: timestampSchema,
  serverTimeMs: timestampSchema,
});

export const boardCursorSchema = z
  .string()
  .regex(/^\d{1,16}:[0-9a-f-]{36}$/)
  .refine((value) => {
    const [time, id] = value.split(":");
    return Number.isSafeInteger(Number(time)) && boardPostIdSchema.safeParse(id).success;
  });

export const boardTimelineSchema = boardPostingStateSchema.extend({
  posts: z.array(boardPostSchema).max(20),
  nextCursor: boardCursorSchema.nullable(),
  // ?pinned=1 の最初のページだけ。運営が固定した投稿で、posts からは除きます。
  pinned: z.array(boardPublishedPostSchema).max(1).optional(),
});

export const boardRepliesSchema = z.strictObject({
  replies: z.array(boardReplySchema).max(50),
  nextCursor: boardCursorSchema.nullable(),
});

export const boardDetailSchema = boardRepliesSchema.extend({
  ...boardPostingStateSchema.shape,
  post: boardPostSchema,
  indexable: z.boolean().optional(),
});

export const boardPostResultSchema = z.strictObject({
  post: boardPublishedPostSchema.nullable(),
  availableAtMs: timestampSchema,
});

export const boardReplyResultSchema = z.strictObject({
  reply: boardReplySchema.nullable(),
  availableAtMs: timestampSchema,
});

export const boardLikeResultSchema = z.strictObject({
  liked: z.boolean(),
  likeCount: countSchema,
});

export const boardReportReasonLabels = {
  harassment: "晒し・嫌がらせ",
  abuse: "暴言",
  spam: "スパム・宣伝",
  personalInfo: "個人情報",
  other: "その他",
} as const;

export type BoardReportReason = keyof typeof boardReportReasonLabels;
export const boardReportReasons = Object.keys(boardReportReasonLabels) as BoardReportReason[];
export const boardReportInputSchema = z.strictObject({ reason: z.enum(boardReportReasons) });

const boardReportIdSchema = z.uuid();
const boardAccountIdSchema = z.string().min(1);

const boardAdminReportSchema = z.strictObject({
  id: boardReportIdSchema,
  postId: boardPostIdSchema,
  parentId: boardPostIdSchema.nullable(),
  postNumber: boardPostNumberSchema.nullable(),
  gameId: gameIdSchema,
  reason: boardReportInputSchema.shape.reason,
  authorName: z.string(),
  text: z.string(),
  postedAtMs: timestampSchema,
  reportedAtMs: timestampSchema,
  status: z.enum(["open", "resolved"]),
  reportCount: countSchema,
  postDeleted: z.boolean(),
  moderatorDeletedAtMs: timestampSchema.nullable(),
  authorStopped: z.boolean(),
  authorWithdrawn: z.boolean(),
});

export const boardAdminPinnedPostSchema = z.strictObject({
  postId: boardPostIdSchema,
  postNumber: boardPostNumberSchema,
  gameId: gameIdSchema,
  text: z.string(),
  postedAtMs: timestampSchema,
});

export const boardAdminSchema = z.strictObject({
  acceptingPosts: z.boolean(),
  pinnedPost: boardAdminPinnedPostSchema.nullable(),
  reports: z.array(boardAdminReportSchema).max(500),
  stoppedSenders: z.array(z.strictObject({ accountId: boardAccountIdSchema, name: z.string() })),
});

export const boardModerationSchema = z.union([
  z.strictObject({ action: z.literal("delete"), postId: boardPostIdSchema }),
  z.strictObject({ action: z.literal("delete"), postNumber: boardPostNumberSchema }),
  z.strictObject({ action: z.literal("stop"), postId: boardPostIdSchema, stopped: z.boolean() }),
  z.strictObject({
    action: z.literal("stop"),
    postNumber: boardPostNumberSchema,
    stopped: z.boolean(),
  }),
  z.strictObject({ action: z.literal("unstop"), accountId: boardAccountIdSchema }),
  z.strictObject({ action: z.literal("accepting"), accepting: z.boolean() }),
  z.strictObject({ action: z.literal("resolve"), reportId: boardReportIdSchema }),
  z.strictObject({ action: z.literal("pin"), postId: boardPostIdSchema }),
  z.strictObject({ action: z.literal("pin"), postNumber: boardPostNumberSchema }),
  z.strictObject({ action: z.literal("unpin") }),
]);

export type BoardAdmin = z.infer<typeof boardAdminSchema>;
export type BoardAdminReport = z.infer<typeof boardAdminReportSchema>;
export type BoardModeration = z.infer<typeof boardModerationSchema>;
export type BoardAuthor = z.infer<typeof boardAuthorSchema>;
export type BoardPostInput = z.infer<typeof boardPostInputSchema>;
export type BoardPost = z.infer<typeof boardPostSchema>;
export type BoardPublishedPost = z.infer<typeof boardPublishedPostSchema>;
export type BoardReply = z.infer<typeof boardReplySchema>;
