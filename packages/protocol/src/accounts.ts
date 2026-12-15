import { z } from "zod";
import { countCharacters } from "./rooms";
import { avatarPresetIdSchema } from "./avatarPresets";
import { profileDetailsSchema } from "./profileDetails";

export const usernameSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/^@/, "").toLowerCase())
  .pipe(z.string().regex(/^[a-z0-9_]{3,20}$/));
export const profileInputSchema = z.object({
  name: z
    .string()
    .trim()
    .refine((value) => countCharacters(value) >= 1 && countCharacters(value) <= 10),
  username: usernameSchema,
});
export const accountProfileSchema = z.object({
  profileId: z.uuid().nullable().optional(),
  name: z.string(),
  username: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  avatarPresetId: avatarPresetIdSchema.optional(),
  profileMessage: profileDetailsSchema.shape.profileMessage.optional(),
  favoriteGames: profileDetailsSchema.shape.favoriteGames.optional(),
  profileCompleted: z.boolean(),
  isGuest: z.boolean().optional(),
  nameCustomized: z.boolean().optional(),
});
export const accountSessionSchema = z.object({ user: accountProfileSchema.nullable() });
export type AccountProfile = z.infer<typeof accountProfileSchema>;

export const getLoginProvidersContract = {
  method: "GET",
  path: "/login-providers",
  response: z
    .object({
      providers: z.union([
        z.tuple([z.literal("google"), z.literal("discord")]),
        z.tuple([z.literal("google"), z.literal("twitter"), z.literal("discord")]),
      ]),
    })
    .strict(),
} as const;
