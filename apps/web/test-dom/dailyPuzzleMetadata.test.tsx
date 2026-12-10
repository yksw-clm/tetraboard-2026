import { expect, test } from "bun:test";
import { createMemoryRouter } from "react-router";
import { startPageMetadata } from "../src/seo/pageMetadata";

test.each(["index,follow", "noindex,follow"])(
  "初回の日付付きパズルのメタ情報を維持し、遷移後は更新する（%s）",
  async (robots) => {
    const previous = document.head.innerHTML;
    document.head.innerHTML =
      '<title>今日のパズル #12（12/10） | TetraBoard</title><meta name="description" content="問題"><meta name="robots" content="index,follow"><link rel="canonical" href="https://tetraboard.net/daily/12"><meta property="og:image" content="https://tetraboard.net/daily/12/og.png"><meta name="twitter:card" content="summary_large_image">';
    document.querySelector('meta[name="robots"]')!.setAttribute("content", robots);
    const router = createMemoryRouter(
      [{ path: "/daily/:number" }, { path: "/daily" }, { path: "/login" }],
      { initialEntries: ["/daily/12"] },
    );
    const stop = startPageMetadata(router);
    try {
      expect(document.title).toBe("今日のパズル #12（12/10） | TetraBoard");
      expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(robots);
      expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
        "https://tetraboard.net/daily/12",
      );
      expect(document.querySelector('meta[property="og:image"]')?.getAttribute("content")).toBe(
        "https://tetraboard.net/daily/12/og.png",
      );
      await router.navigate("/login");
      await router.navigate("/daily");
      expect(document.title).toBe("今日のパズル | TetraBoard");
    } finally {
      stop();
      router.dispose();
      document.head.innerHTML = previous;
    }
  },
);
