import { expect, test } from "bun:test";
import { ToastQueue } from "../src/lib/notifications/toastQueue.ts";
import { badgeToastTitle } from "../src/lib/notifications/badgeNotificationPresentation.ts";
const content = { title: "お知らせ", description: "本文" };
test("新しいトーストを手前に出し、閉じる操作は一度だけ通知して退場後に取り除く", async () => {
  const queue = new ToastQueue();
  let closed = 0;
  const first = queue.add(content, { timeout: 0 });
  const second = queue.add(content, { onClose: () => closed++ });
  expect(queue.visibleToasts.map((t) => t.key)).toEqual([second, first]);
  queue.close(second);
  queue.close(second);
  expect(closed).toBe(1);
  expect(queue.visibleToasts[0]?.exiting).toBe(true);
  await Bun.sleep(330);
  expect(queue.visibleToasts.map((t) => t.key)).toEqual([first]);
  queue.clear();
});
test("非表示、ホバー、フォーカスがすべて解除された後に自動で閉じる", async () => {
  const queue = new ToastQueue();
  queue.pause("hidden", true);
  let closed = false;
  queue.add(content, { timeout: 10, onClose: () => (closed = true) });
  queue.pause("focus", true);
  queue.pause("hover", true);
  queue.pause("hidden", false);
  queue.pause("hover", false);
  await Bun.sleep(30);
  expect(closed).toBe(false);
  queue.pause("focus", false);
  await Bun.sleep(30);
  expect(closed).toBe(true);
});
test("バッジの新規、更新、同時獲得を区別する", () => {
  const award = {
    id: "a",
    game: "four-shogi" as const,
    badges: [{ id: "wins" as const, tier: 1 as const, previousTier: 0 as const, value: 1 }],
  };
  expect(badgeToastTitle(award)).toBe("バッジを獲得しました！");
  const next = { id: "games" as const, tier: 2 as const, previousTier: 1 as const, value: 10 };
  expect(badgeToastTitle({ ...award, badges: [next] })).toBe("バッジが星2になりました！");
  expect(badgeToastTitle({ ...award, badges: [...award.badges, next] })).toBe(
    "バッジを2個獲得・更新しました！",
  );
});
