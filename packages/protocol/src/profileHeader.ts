import { z } from "zod";

export const profileHeaderWidth = 1200;
export const profileHeaderHeight = 300;
export const profileHeaderSourceLimit = 5 * 1024 * 1024;
export const profileHeaderImageLimit = 1024 * 1024;
export const profileHeaderAccountPath = "/account/supporter/profile-header";
export const profileHeaderPlayerPath = "/players/:profileId/header";
export const profileHeaderImagePath = `${profileHeaderPlayerPath}/:generation`;

const uuid = z.uuid();
const viewerRef = z.string().min(1).max(128);
const imageUrl = z.string().regex(/^\/api\/players\/[0-9a-f-]{36}\/header\/[0-9a-f-]{36}$/);

export const profileHeaderParams = z.strictObject({ profileId: uuid });
export const profileHeaderImageParams = profileHeaderParams.extend({ generation: uuid });

export function profileHeaderMetadataUrl(profileId: string) {
  return `/api/players/${profileId}/header`;
}

export function profileHeaderImageUrl(profileId: string, generation: string) {
  return `${profileHeaderMetadataUrl(profileId)}/${generation}`;
}

export const publicProfileHeaderSchema = z.strictObject({ imageUrl: imageUrl.nullable() });

export const ownProfileHeaderSchema = z.strictObject({
  version: uuid.nullable(),
  hasImage: z.boolean(),
  canReplace: z.boolean(),
  viewerRef,
});
export type OwnProfileHeader = z.infer<typeof ownProfileHeaderSchema>;

export const profileHeaderOperationSchema = z.strictObject({
  action: z.enum(["replace", "remove"]),
  operationId: uuid,
  version: uuid.nullable(),
  viewerRef,
});
export type ProfileHeaderOperation = z.infer<typeof profileHeaderOperationSchema>;
