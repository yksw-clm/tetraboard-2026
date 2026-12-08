import { expect, test } from "bun:test";
import { Suspense } from "react";
import { preloadableComponent } from "../src/shared/ui/preloadableComponent";
import { act, render } from "./harness";

test("先読みに失敗したダイアログは、開くときに読み込み直す", async () => {
  let calls = 0;
  const [View, preload] = preloadableComponent<{ label: string }>(async () => {
    calls += 1;
    if (calls === 1) throw new Error("network");
    return ({ label }) => <p>{label}</p>;
  });

  await preload();
  expect(calls).toBe(1);

  const view = render(
    <Suspense fallback={<span>読み込み中</span>}>
      <View label="開きました" />
    </Suspense>,
  );
  await act(async () => {
    await preload();
  });
  expect(calls).toBe(2);
  expect(view.textContent).toContain("開きました");
});

test("先読み済みのダイアログは、待たずに表示する", async () => {
  const [View, preload] = preloadableComponent<{ label: string }>(async () => ({ label }) => (
    <p>{label}</p>
  ));
  await preload();
  const view = render(
    <Suspense fallback={<span>読み込み中</span>}>
      <View label="すぐ表示" />
    </Suspense>,
  );
  expect(view.textContent).toContain("すぐ表示");
  expect(view.textContent).not.toContain("読み込み中");
});
