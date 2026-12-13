import type { BoardPost } from "@tetraboard/protocol/board";
import {
  boardPost,
  boardPostColumns,
  boardPostFrom,
  boardPublishedSql,
  type BoardRow,
} from "./boardRows";

// 運営が固定した投稿。固定は 1 件だけで、削除された投稿と退会した人の投稿は出しません。
export const boardPinnedSql = (alias: string) =>
  `${alias}.pinned_at_ms IS NOT NULL AND ${alias}.parent_id IS NULL AND ${boardPublishedSql(alias)}`;

export async function readPinnedBoardPosts(db: D1Database, viewer: string | null) {
  const { results } = await db
    .prepare(`SELECT ${boardPostColumns} ${boardPostFrom}
 WHERE ${boardPinnedSql("p")} ORDER BY p.pinned_at_ms DESC,p.id DESC LIMIT 1`)
    .bind(viewer)
    .all<BoardRow>();
  return results.flatMap((row) => {
    const post = boardPost(row, viewer);
    return post?.status === "published" ? [post] : [];
  }) satisfies BoardPost[];
}

export async function readAdminPinnedPost(db: D1Database) {
  return db
    .prepare(`SELECT p.id AS postId,n.number AS postNumber,p.game_id AS gameId,p.body AS text,
 p.posted_at_ms AS postedAtMs FROM board_posts p JOIN board_post_numbers n ON n.post_id=p.id
 WHERE ${boardPinnedSql("p")} ORDER BY p.pinned_at_ms DESC,p.id DESC LIMIT 1`)
    .first<{
      postId: string;
      postNumber: number;
      gameId: string;
      text: string;
      postedAtMs: number;
    }>();
}

// 管理者が書いた、公開中の投稿（返信でない）だけを固定します。前の固定は外します。
export async function pinBoardPost(
  db: D1Database,
  postId: string,
  adminIds: readonly string[],
  now: number,
) {
  const placeholders = adminIds.map(() => "?").join(",");
  const [, pinned] = await db.batch([
    db
      .prepare(`UPDATE board_posts SET pinned_at_ms=NULL WHERE pinned_at_ms IS NOT NULL AND id<>?1
 AND EXISTS(SELECT 1 FROM board_posts t WHERE t.id=?1 AND t.parent_id IS NULL
 AND t.account_id IN (${placeholders}) AND ${boardPublishedSql("t")})`)
      .bind(postId, ...adminIds),
    db
      .prepare(`UPDATE board_posts SET pinned_at_ms=?2 WHERE id=?1 AND parent_id IS NULL
 AND account_id IN (${placeholders}) AND ${boardPublishedSql("board_posts")}`)
      .bind(postId, now, ...adminIds),
  ]);
  return Boolean(pinned!.meta.changes);
}

export async function unpinBoardPosts(db: D1Database) {
  await db.prepare("UPDATE board_posts SET pinned_at_ms=NULL WHERE pinned_at_ms IS NOT NULL").run();
}
