import { error } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";

export const trailingSlash = "ignore";
export const load = (async ({ parent }) => {
  // 大会が存在しない場合も、詳細のレイアウトと再取得に使う番号を残します。
  const { content } = await parent();
  if (content === null) error(404);
}) satisfies PageServerLoad;
