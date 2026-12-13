import {
  boardCursorSchema,
  boardPostInputSchema,
  scanBoardLinks,
} from "@tetraboard/protocol/board";
import { z } from "zod";
import { readLimitedBody } from "./readLimitedBody";

const boardPageCursor = boardCursorSchema.transform((cursor) => ({
  postedAtMs: Number(cursor.slice(0, cursor.indexOf(":"))),
  id: cursor.slice(cursor.indexOf(":") + 1),
}));

const timelineLimit = z.string().regex(/^\d+$/).transform(Number).pipe(z.int().min(1).max(20));
const includeAttachments = z.literal("1").optional();
export const boardTimelineQuery = z.object({
  before: boardPageCursor.optional(),
  limit: timelineLimit.prefault("20"),
  includeAttachments,
  pinned: z.literal("1").optional(),
});
export const boardRepliesQuery = z.object({
  after: boardPageCursor.optional(),
  includeAttachments,
});

export async function readBoardJson(request: Request, limit: number): Promise<unknown> {
  const bytes = await readLimitedBody(request, limit);
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes));
  } catch {
    return null;
  }
}

export async function readBoardInput(request: Request, origin: string) {
  const input = boardPostInputSchema.safeParse(await readBoardJson(request, 64 * 1024));
  if (!input.success) {
    if (input.error.issues.every(({ path }) => path[0] === "attachment"))
      return { status: "invalidAttachment" } as const;
    return { status: "invalidBody" } as const;
  }
  if (scanBoardLinks(input.data.text, origin).some(({ link }) => link === null))
    return { status: "invalidLink" } as const;
  return { status: "valid", input: input.data } as const;
}
