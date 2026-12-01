import { roomCodeSchema } from "@tetraboard/protocol";
import { Hono } from "hono";
import { adminIdentity } from "../admin/auth";

export const roomAdminRoutes = new Hono<{ Bindings: Env }>();

roomAdminRoutes.onError((_error, c) =>
  c.json({ message: "ルーム名を消せませんでした。もう一度お試しください。" }, 503),
);

roomAdminRoutes.post("/admin/rooms/:code/room-name/clear", async (c) => {
  c.header("Cache-Control", "no-store");
  if (c.req.header("Origin") !== c.env.APP_ORIGIN)
    return c.json({ message: "操作元を確認できません。" }, 403);
  const identity = await adminIdentity(c.req.raw, c.env);
  if (identity.status !== 200) return c.json({ message: identity.message }, identity.status);

  const code = roomCodeSchema.safeParse(c.req.param("code"));
  if (!code.success) return c.json({ message: "部屋番号は5桁の数字で入力してください。" }, 400);
  const status = await c.env.GAME_ROOM.getByName(code.data).clearRoomName();
  if (status === "not_found") return c.json({ message: "ルームが見つかりません。" }, 404);
  return c.json({ message: "ルーム名を消しました。" });
});
