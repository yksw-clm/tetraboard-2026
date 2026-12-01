import { expect, test } from "bun:test";
import { Rooms } from "../src/Rooms";
import { enter, flush, press, render, requests } from "../../web/test-dom/support";

test("部屋番号を検証し、削除結果と失敗を表示して再試行できる", async () => {
  const view = render(<Rooms />);
  const field = view.querySelector<HTMLInputElement>("input")!;
  press(view, "ルーム名を消す");
  expect(view.querySelector('[role="alert"]')?.textContent).toContain("5桁の数字");
  expect(requests).toHaveLength(0);

  enter(field, "00123");
  press(view, "ルーム名を消す");
  expect(requests.at(-1)?.url).toBe("/api/admin/rooms/00123/room-name/clear");
  expect(requests.at(-1)?.init.method).toBe("POST");
  expect(field.disabled).toBe(true);
  requests.at(-1)!.respond({ message: "ルームが見つかりません。" }, 404);
  await flush();
  expect(view.querySelector('[role="alert"]')?.textContent).toBe("ルームが見つかりません。");

  press(view, "ルーム名を消す");
  requests.at(-1)!.respond({ message: "処理できませんでした。" }, 503);
  await flush();
  expect(view.querySelector('[role="alert"]')?.textContent).toBe("処理できませんでした。");

  press(view, "ルーム名を消す");
  requests.at(-1)!.respond({ message: "ルーム名を消しました。" });
  await flush();
  expect(view.querySelector('[role="status"]')?.textContent).toBe("ルーム名を消しました。");
});
