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
  operationId: z.uuidv7(),
  version: uuid.nullable(),
  viewerRef,
});
export type ProfileHeaderOperation = z.infer<typeof profileHeaderOperationSchema>;

// The issue time is part of the operation ID, so expiration cannot be extended on replay.
export function profileHeaderOperationId(issuedAtMs: number) {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const view = new DataView(bytes.buffer);
  view.setUint16(0, Math.floor(issuedAtMs / 2 ** 32));
  view.setUint32(2, issuedAtMs);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function profileHeaderOperationIssuedAt(id: string) {
  return Number.parseInt(id.slice(0, 8) + id.slice(9, 13), 16);
}
