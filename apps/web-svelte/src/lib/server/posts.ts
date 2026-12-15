import { error, redirect } from "@sveltejs/kit";
import { parseBoardPostNumber } from "@tetraboard/protocol/board";
import { boardPostPath } from "@tetraboard/protocol/board-pages";
import type { LobbyGame } from "../../params/lobbyGame.ts";
import { gameThemes } from "../appTheme.ts";
import { isProductionOrigin } from "./site.ts";
import { boardApi } from "../components/posts/api.ts";
import { BoardRequestError } from "../components/posts/requestError.ts";

type Environment = { APP_ORIGIN: string; API: { fetch(request: Request): Promise<Response> } };
type HeadersSetter = (headers: Record<string, string>) => void;
function publicApi(env: Environment) {
  return boardApi(env.APP_ORIGIN, (path, init) =>
    env.API.fetch(new Request(new URL(path, env.APP_ORIGIN), init)),
  );
}
// Worker の readWithinDeadline と同じ期限を、応答本文の読み取りまで含めて適用します。
async function readPublic<T>(
  env: Environment,
  read: (api: ReturnType<typeof boardApi>, signal: AbortSignal) => Promise<T>,
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read(publicApi(env), controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("Board read timed out"));
        }, 1500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function headers(set: HeadersSetter, indexable = false) {
  set({ "Cache-Control": "no-store", ...(!indexable && { "X-Robots-Tag": "noindex, follow" }) });
}
const shell = { homeLabel: "総合ロビーへ", ownMain: true };

export async function timelinePage(env: Environment, set: HeadersSetter, game: LobbyGame | null) {
  headers(set);
  const initial = await readPublic(env, (api, signal) => api.timeline(game, signal)).catch(
    () => null,
  );
  return {
    game,
    number: null,
    initial,
    shell: { ...shell, theme: game ? gameThemes[game] : ("default" as const) },
  };
}

export async function detailPage(env: Environment, set: HeadersSetter, url: URL) {
  const number = parseBoardPostNumber(
    url.pathname.split("/")[2]?.replace(/%3([0-9])/g, "$1") ?? "",
  );
  if (number === null) {
    headers(set);
    error(404);
  }
  const path = boardPostPath(number);
  if (url.pathname !== path)
    redirect(308, new URL(path + url.search, url).href, { external: [url.origin] });
  const initial = await readPublic(env, (api, signal) => api.detail(number, signal)).catch(
    (cause: unknown) => {
      headers(set);
      error(cause instanceof BoardRequestError && cause.status === 404 ? 404 : 503);
    },
  );
  headers(
    set,
    isProductionOrigin(env.APP_ORIGIN) &&
      initial.indexable === true &&
      initial.post.status === "published",
  );
  return {
    game: null,
    number,
    initial,
    shell: { ...shell, theme: gameThemes[initial.post.gameId] },
  };
}
