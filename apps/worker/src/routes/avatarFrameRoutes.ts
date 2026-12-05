import { Hono } from "hono";
import { avatarFramesPath, avatarFramesQuery } from "@tetraboard/protocol";
import { resolveAvatarFrameSubjects } from "../adapters/payments/avatarFrameSubjects";
import { readPublicAvatarFrames } from "../adapters/payments/supporterAvatarFrame";
import { readLimitedBody } from "./readLimitedBody";

export const avatarFrameRoutes = new Hono<{ Bindings: Env }>();

avatarFrameRoutes.post(avatarFramesPath, async (c) => {
  c.header("Cache-Control", "no-store");
  let input: unknown;
  try {
    const bytes = await readLimitedBody(c.req.raw, 32_768);
    if (bytes) input = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return c.json({}, 400);
  }
  const query = avatarFramesQuery.safeParse(input);
  if (!query.success) return c.json({}, 400);
  try {
    const ids = await resolveAvatarFrameSubjects(c.env, query.data);
    const frames = await readPublicAvatarFrames(
      c.env,
      ids.flatMap((id) => (id ? [id] : [])),
    );
    return c.json(ids.map((id) => (id && frames.has(id) ? { avatarFrame: "gold" } : {})));
  } catch {
    return c.json({}, 503);
  }
});
