// 固定版 Better Auth の OAuth state と追加連携の最長寿命を同じミリ秒境界で扱います。
export const providerAuthorizationLifetimeMs = 10 * 60_000;
export const oauthDatabaseNow = "CAST(unixepoch('now','subsec')*1000 AS INTEGER)";
