import { expect, test } from "bun:test";
import {
  ownProfileHeaderSchema,
  profileHeaderImageUrl,
  profileHeaderOperationId,
  profileHeaderOperationIssuedAt,
  profileHeaderOperationSchema,
  publicProfileHeaderSchema,
} from "../src/profileHeader";

const profileId = "10000000-0000-4000-8000-000000000001";
const version = "20000000-0000-4000-8000-000000000002";

test("公開ヘッダーの応答は同一オリジンの画像URLまたは空の値だけに制限する", () => {
  const imageUrl = profileHeaderImageUrl(profileId, version);
  expect(publicProfileHeaderSchema.parse({ imageUrl })).toEqual({ imageUrl });
  expect(publicProfileHeaderSchema.parse({ imageUrl: null })).toEqual({ imageUrl: null });
  for (const extra of [{ version }, { viewerRef: "session" }, { eligible: true }, { until: 60 }])
    expect(publicProfileHeaderSchema.safeParse({ imageUrl, ...extra }).success).toBe(false);
  expect(
    publicProfileHeaderSchema.safeParse({ imageUrl: `https://example.test${imageUrl}` }).success,
  ).toBe(false);
  expect(
    publicProfileHeaderSchema.safeParse({ imageUrl: `/profile-headers/${version}.webp` }).success,
  ).toBe(false);
});

test("本人用の版と操作IDの境界で保管キーや任意の更新を受理しない", () => {
  const operation = {
    action: "remove" as const,
    operationId: profileHeaderOperationId(1_790_899_200_000),
    version: null,
    viewerRef: "session",
  };
  expect(profileHeaderOperationSchema.parse(operation)).toEqual(operation);
  expect(profileHeaderOperationIssuedAt(operation.operationId)).toBe(1_790_899_200_000);
  expect(profileHeaderOperationSchema.safeParse({ ...operation, objectKey: version }).success).toBe(
    false,
  );
  expect(profileHeaderOperationSchema.safeParse({ ...operation, viewerRef: "" }).success).toBe(
    false,
  );
  expect(
    ownProfileHeaderSchema.safeParse({
      version: null,
      canReplace: false,
      hasImage: false,
      viewerRef: "session",
    }).success,
  ).toBe(true);
});
