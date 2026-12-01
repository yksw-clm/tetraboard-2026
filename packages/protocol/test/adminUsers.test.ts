import { expect, test } from "bun:test";
import { adminUsersContract, adminUsersPageSize } from "../src/admin";

test("一覧は現在のタブと安全な整数のカーソルを受け付ける", () => {
  const { query } = adminUsersContract;
  expect(query.parse({ status: "unlinked" })).toEqual({ status: "unlinked", cursor: null });
  expect(query.parse({ status: "linked", cursor: "linked:1783248720250:41" })).toEqual({
    status: "linked",
    cursor: { createdAtMs: 1783248720250, rowId: 41 },
  });
  for (const cursor of [
    "",
    "unlinked:1783248720250:41",
    "linked:1:0",
    "linked:1:-1",
    "linked:01:1",
    "linked:1e3:1",
    "linked:1:9007199254740993",
    "linked:9007199254740993:1",
    `linked:1:${"1".repeat(500)}`,
  ])
    expect(query.safeParse({ status: "linked", cursor }).success).toBe(false);
  expect(query.safeParse({ status: "all" }).success).toBe(false);
  expect(query.safeParse({ status: "linked", limit: "1000" }).success).toBe(false);
});

test("応答は50件までで、表示項目と同一オリジンのアイコンURLだけを受け付ける", () => {
  const { response } = adminUsersContract;
  const row = {
    name: null,
    username: "guest_0123456789abcd",
    avatarUrl: "/api/avatars/10000000-0000-4000-8000-000000000001",
    profileId: null,
    createdAtMs: 1783248720250,
    lastLoginAtMs: null,
  };
  const accepts = (users: unknown[]) => response.safeParse({ users, nextCursor: null }).success;
  expect(accepts(Array(adminUsersPageSize).fill(row))).toBe(true);
  expect(accepts(Array(adminUsersPageSize + 1).fill(row))).toBe(false);
  expect(accepts([{ ...row, avatarUrl: "https://provider.example/avatar" }])).toBe(false);
  expect(accepts([{ ...row, profileId: "not-a-uuid" }])).toBe(false);
  expect(accepts([{ ...row, id: "internal" }])).toBe(false);
});
