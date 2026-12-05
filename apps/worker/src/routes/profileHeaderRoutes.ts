import { resolvePublicPlayer } from "@tetraboard/context-account";
import {
  profileHeaderAccountPath,
  profileHeaderImageLimit,
  profileHeaderImageParams,
  profileHeaderImagePath,
  profileHeaderImageUrl,
  profileHeaderParams,
  profileHeaderPlayerPath,
  type OwnProfileHeader,
} from "@tetraboard/protocol/profile-header";
import { Hono, type MiddlewareHandler } from "hono";
import { accountSessionIdentity } from "../adapters/account/auth";
import { playerProfilePorts } from "../adapters/account/playerProfile";
import {
  applyProfileHeaderOperation,
  readOwnProfileHeader,
  readPublicProfileHeader,
  validProfileHeaderKey,
} from "../adapters/payments/profileHeaders";
import {
  supporterWritesAvailable,
  type SupporterIdentity,
} from "../adapters/payments/supporterAccess";
import { supporterViewerRef } from "../adapters/payments/supporterViewerRef";
import { decodesAsProfileHeader } from "./profileHeaderDecoder";
import { readProfileHeaderInput, validProfileHeaderWebp } from "./profileHeaderInput";

export const ownProfileHeaderRoutes = new Hono<{ Bindings: Env }>();
export const publicProfileHeaderRoutes = new Hono<{ Bindings: Env }>();

const noStore: MiddlewareHandler = async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
};
ownProfileHeaderRoutes.use(profileHeaderAccountPath, noStore);
publicProfileHeaderRoutes.use(profileHeaderPlayerPath, noStore);
publicProfileHeaderRoutes.use(profileHeaderImagePath, noStore);

for (const routes of [ownProfileHeaderRoutes, publicProfileHeaderRoutes]) {
  routes.onError((_error, c) => {
    c.header("Cache-Control", "no-store");
    return c.json({ code: "unavailable" }, 503);
  });
}

async function ownerIdentity(request: Request, env: Env) {
  const session = await accountSessionIdentity(request, env, { refresh: false });
  return session && { accountId: session.user.id, sessionId: session.sessionId };
}

async function ownerView(env: Env, identity: SupporterIdentity, viewerRef: string) {
  const header = await readOwnProfileHeader(env, identity);
  return (
    header &&
    ({
      version: header.version,
      hasImage: Boolean(header.hasImage),
      canReplace: Boolean(header.canReplace),
      viewerRef,
    } satisfies OwnProfileHeader)
  );
}

ownProfileHeaderRoutes.get(profileHeaderAccountPath, async (c) => {
  const identity = await ownerIdentity(c.req.raw, c.env);
  if (!identity) return c.json({ code: "unauthorized" }, 401);
  const viewerRef = await supporterViewerRef(c.env, identity.accountId, identity.sessionId);
  c.header("Date", new Date().toUTCString());
  const view = await ownerView(c.env, identity, viewerRef);
  return view ? c.json(view) : c.json({ code: "unauthorized" }, 401);
});

ownProfileHeaderRoutes.post(profileHeaderAccountPath, async (c) => {
  const identity = await ownerIdentity(c.req.raw, c.env);
  if (!identity) return c.json({ code: "unauthorized" }, 401);
  const data = await readProfileHeaderInput(c.req.raw);
  if (!data) return c.json({ code: "invalid_input" }, 400);
  const viewerRef = await supporterViewerRef(c.env, identity.accountId, identity.sessionId);
  if (data.input.viewerRef !== viewerRef) return c.json({ code: "session_changed" }, 409);
  if (!(await supporterWritesAvailable(c.env))) return c.json({ code: "unavailable" }, 503);
  const result = await applyProfileHeaderOperation(
    c.env,
    identity,
    data.input,
    data.image,
    decodesAsProfileHeader,
  );
  if (result === "invalid_image") return c.json({ code: "invalid_input" }, 400);
  if (result === "conflict") return c.json({ code: "version_conflict" }, 409);
  if (result === "forbidden") return c.json({ code: "forbidden" }, 403);
  c.header("Date", new Date().toUTCString());
  const view = await ownerView(c.env, identity, viewerRef);
  return view ? c.json(view) : c.json({ code: "unauthorized" }, 401);
});

function hasHeaderImage(file: R2Object | null) {
  return (
    file?.httpMetadata?.contentType === "image/webp" &&
    file.size > 0 &&
    file.size <= profileHeaderImageLimit
  );
}

async function displayableHeader(env: Env, requestedId: string, generation: string | null) {
  const player = await resolvePublicPlayer(playerProfilePorts(env, false), requestedId);
  if (!player || player.profile.isAnonymous) return null;
  const current = await readPublicProfileHeader(
    env,
    player.accountId,
    player.profileId,
    generation,
  );
  return current && validProfileHeaderKey(current.object_key)
    ? { ...current, profileId: player.profileId }
    : null;
}

publicProfileHeaderRoutes.get(profileHeaderPlayerPath, async (c) => {
  const params = profileHeaderParams.safeParse(c.req.param());
  if (!params.success) return c.json({ imageUrl: null }, 404);
  const { profileId } = params.data;
  const header = await displayableHeader(c.env, profileId, null);
  if (!header) return c.json({ imageUrl: null });
  const file = await c.env.OBJECT_STORAGE.head(header.object_key);
  if (!file || !hasHeaderImage(file)) return c.json({ imageUrl: null });
  const current = await displayableHeader(c.env, profileId, header.public_generation);
  return c.json({
    imageUrl:
      current?.object_key === header.object_key
        ? profileHeaderImageUrl(current.profileId, current.public_generation)
        : null,
  });
});

publicProfileHeaderRoutes.get(profileHeaderImagePath, async (c) => {
  const params = profileHeaderImageParams.safeParse(c.req.param());
  if (!params.success) return c.body(null, 404);
  const { profileId, generation } = params.data;
  const header = await displayableHeader(c.env, profileId, generation);
  if (!header) return c.body(null, 404);

  const bucket = c.env.OBJECT_STORAGE;
  let bytes: ArrayBuffer | null = null;
  if (c.req.raw.method === "HEAD") {
    const file = await bucket.head(header.object_key);
    if (!file || !hasHeaderImage(file)) return c.body(null, 404);
  } else {
    const file = await bucket.get(header.object_key);
    if (!file || !hasHeaderImage(file)) return c.body(null, 404);
    bytes = await file.arrayBuffer();
    if (!validProfileHeaderWebp(new Uint8Array(bytes))) return c.body(null, 404);
  }
  // Buffer before the final eligibility check, so a slow R2 read cannot expose a revoked version.
  const current = await displayableHeader(c.env, profileId, generation);
  if (current?.object_key !== header.object_key) return c.body(null, 404);
  const headers = { "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff" };
  return bytes ? c.body(bytes, 200, headers) : c.body(null, 200, headers);
});
