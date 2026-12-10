import { dailyPuzzleDate } from "@tetraboard/daily-puzzle";
import { openGraphTags } from "@tetraboard/protocol/room-sharing";
import { readDailyShogiPuzzle } from "../adapters/dailyPuzzle/dailyPuzzles";
import { readWithinDeadline } from "../htmlAssets";
import { serveShareHtml } from "../roomShareHtml";

const description =
  "将棋の3手詰め、四人将棋の1手詰め、リバーシの終盤の最善手、五目並べの四を続けて勝つ手筋の4問。登録なしでブラウザから解けます。";

export async function serveDailyHtml(request: Request, assets: Fetcher, env: Env, number?: number) {
  let date: string | undefined;
  if (number !== undefined) {
    if (!Number.isSafeInteger(number) || number < 1) return null;
    const row = await readWithinDeadline(
      () => readDailyShogiPuzzle(env.APP_DB, dailyPuzzleDate(Date.now()), number),
      "Daily puzzle metadata unavailable",
    );
    if (!row) return null;
    date = row.date;
  }
  const path = number === undefined ? "/daily" : `/daily/${number}`;
  const canonical = new URL(path, env.APP_ORIGIN).href;
  const dateParts = date?.split("-");
  const title =
    number === undefined
      ? "今日のパズル | TetraBoard"
      : `今日のパズル #${number}（${Number(dateParts![1])}/${Number(dateParts![2])}） | TetraBoard`;
  const image = number === undefined ? undefined : new URL(`${path}/og.png`, env.APP_ORIGIN).href;
  const alt = `今日のパズル #${number} の将棋の問題の局面`;
  const tags = openGraphTags({ title, description }, canonical, "shogi").map((tag) => {
    if (image && (tag.key === "og:image" || tag.key === "twitter:image"))
      return { ...tag, value: image };
    if (image && (tag.key === "og:image:alt" || tag.key === "twitter:image:alt"))
      return { ...tag, value: alt };
    return tag;
  });
  return serveShareHtml(
    request,
    assets,
    { title, tags: [{ kind: "name", key: "description", value: description }, ...tags] },
    {
      canonical,
      robots: env.APP_ORIGIN === "https://tetraboard.net" ? "index,follow" : "noindex,follow",
    },
  );
}
