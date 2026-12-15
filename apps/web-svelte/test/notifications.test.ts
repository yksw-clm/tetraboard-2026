import { expect, test, spyOn } from "bun:test";
import { isAnonymousRead } from "../src/lib/notifications/anonymousReads.ts";
import { createNotificationCenter } from "../src/lib/notifications/notificationCenter.ts";
import { parseNotificationList } from "../src/lib/notifications/notificationResponses.ts";
import { NotificationCache } from "../src/lib/notifications/notificationCache.ts";

function page() {
  return parseNotificationList({
    upperBound: 7,
    nextCursor: null,
    notifications: [7, 6, 5].map((id) => ({
      id,
      kind: "announcement",
      createdAtMs: 0,
      legacy: false,
      read: false,
      announcement: { title: "お知らせ", body: "本文", id: String(id), date: "2026-01-01" },
    })),
  });
}
test("匿名の既読は初回・一括既読の上限と個別の番号、旧記事で決まる", () => {
  const reads = { through: 5, ids: [7] };
  expect([5, 6, 7].map((id) => isAnonymousRead(reads, id, false))).toEqual([true, false, true]);
  expect(isAnonymousRead(reads, 9, true)).toBe(true);
});
test("個別既読と一括既読は古い応答で巻き戻さず、上限より新しい未読と別の本人に影響しない", () => {
  const cache = new NotificationCache("one");
  cache.store(page());
  cache.markRead(6);
  cache.markThrough(5);
  cache.markThrough(4);
  expect(cache.store(page()).notifications.map((n) => n.read)).toEqual([false, true, true]);
  expect(new NotificationCache("two").store(page()).notifications.every((n) => !n.read)).toBe(true);
});
test("通知の取得に返信を含め、詳細は番号、一括は取得時の上限を送信し、404は一覧から除く", async () => {
  const calls: string[] = [];
  const request = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        calls.push([init?.method ?? "GET", url, init?.body].filter(Boolean).join(" "));
        if (String(url).includes("/unread"))
          return Response.json({ hasUnread: true, upperBound: 7 });
        if (init?.body === '{"id":7}') return new Response(null, { status: 404 });
        return Response.json(page());
      },
      { preconnect: fetch.preconnect },
    ),
  );
  const center = createNotificationCenter("one", false);
  try {
    const result = await center.list();
    await center.read(result.notifications[1]!);
    await center.readAll(5);
    await expect(center.read(result.notifications[0]!)).rejects.toThrow();
    expect(center.cache.getSnapshot()?.notifications.map((n) => [n.id, n.read])).toEqual([
      [6, true],
      [5, true],
    ]);
    expect(calls).toContain("GET /api/notifications?replies=1");
    expect(calls).toContain("GET /api/account/notifications/unread?replies=1");
    expect(calls).toContain('POST /api/account/notifications/read {"id":6}');
    expect(calls).toContain('POST /api/account/notifications/read-all {"through":5}');
  } finally {
    center.dispose();
    request.mockRestore();
  }
});
