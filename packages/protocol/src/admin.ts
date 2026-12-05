import { z } from "zod";
import { playerProfileReferenceSchema } from "./playerProfiles";
import { avatarFrameSchema } from "./avatarFrames";

export const adminGoogleReauthCode = "google_reauth_required";
export const adminGoogleReauthPath = "/login?destination=admin&reauth=google";

export const adminSessionSchema = z.object({ name: z.string(), username: z.string().nullable() });
export const adminSessionContract = {
  method: "GET",
  path: "/api/admin/session",
  response: adminSessionSchema,
} as const;

export const adminUsersPageSize = 50;
const adminUserStatusSchema = z.enum(["linked", "unlinked"]);
const adminUsersCursorSchema = z
  .string()
  .max(48)
  .regex(/^(linked|unlinked):(0|-?[1-9][0-9]*):[1-9][0-9]*$/)
  .refine((cursor) => {
    const [, createdAtMs, rowId] = cursor.split(":");
    return Number.isSafeInteger(Number(createdAtMs)) && Number.isSafeInteger(Number(rowId));
  });
const adminUsersQuerySchema = z
  .strictObject({
    status: adminUserStatusSchema,
    cursor: adminUsersCursorSchema.optional(),
  })
  .refine(({ status, cursor }) => cursor === undefined || cursor.startsWith(`${status}:`))
  .transform(({ status, cursor }) => {
    if (cursor === undefined) return { status, cursor: null };
    const [, createdAtMs, rowId] = cursor.split(":");
    return { status, cursor: { createdAtMs: Number(createdAtMs), rowId: Number(rowId) } };
  });
const adminUserSchema = z.strictObject({
  avatarFrame: avatarFrameSchema,
  name: z.string().nullable(),
  username: z.string().nullable(),
  avatarUrl: z.string().regex(/^\/api\/avatars\/[0-9a-f-]{36}$/),
  profileId: playerProfileReferenceSchema.shape.profileId.nullable(),
  createdAtMs: z.int(),
  lastLoginAtMs: z.int().nonnegative().nullable(),
});
export const adminUsersContract = {
  method: "GET",
  path: "/api/admin/users",
  query: adminUsersQuerySchema,
  response: z.strictObject({
    users: z.array(adminUserSchema).max(adminUsersPageSize),
    nextCursor: adminUsersCursorSchema.nullable(),
  }),
} as const;
export type AdminUserStatus = z.infer<typeof adminUserStatusSchema>;
export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;
export type AdminUser = z.infer<typeof adminUserSchema>;
