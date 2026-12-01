import { z } from "zod";
import { getPublicMatchContract } from "./matches";
import { countCharacters } from "./rooms";

export { parseBoardPostNumber } from "./boardIds";

export const boardTextLimit = 1000;

export function boardTextLength(text: string): number {
  return countCharacters(text.trim());
}

export const boardTextSchema = z
  .string()
  .trim()
  .min(1)
  .refine((text) => boardTextLength(text) <= boardTextLimit);

export const boardAttachmentSchema = z.strictObject({
  matchId: getPublicMatchContract.params.shape.matchId,
  position: z.int().nonnegative(),
});

export type BoardAttachment = z.infer<typeof boardAttachmentSchema>;
