import { parseBoardPostNumber } from "@tetraboard/protocol/board-draft";
import { fourShogiPracticePath } from "@tetraboard/protocol/games";

export const allBoardPath = "/posts";
export const boardPagePathPattern =
  /^\/(?:games\/([^/]+)\/posts\/?(?:\?match=[0-9a-fA-F-]+&position=\d+)?|posts(?:\/([^/]+))?\/?)$/;

export function isAllBoardPath(path: string) {
  return path === allBoardPath || path === `${allBoardPath}/`;
}

export function matchedBoardPostNumber(pathname: string, param: string | undefined) {
  return boardPagePathPattern.exec(pathname)?.[2] ? parseBoardPostNumber(param ?? "") : null;
}

export function isGameViewPath(path: string): boolean {
  return (
    path.replace(/\/$/, "") === fourShogiPracticePath ||
    /^\/(?:rooms|matches)\/[^/]+\/?$|^\/account\/matches\/[^/]+\/?$/.test(path)
  );
}
