import { Hono, type Context } from "hono";
import { accountSessionSchema, usernameSchema } from "@tetraboard/protocol";
import {
  GuestLinkError,
  createTemporaryUsername,
  isGuestUsernameCollision,
  keptSetupUsername,
  saveProfile,
  temporaryUsernameAttempts,
  type SetupUsernamePolicy,
} from "@tetraboard/context-account";
import { legalVersion } from "@tetraboard/protocol/privacy";
import { writeProfileCompletionUsage } from "../usageEvents/registration";
import { finishAvatarUpload } from "../adapters/privacy/avatarUploads";
import { isDeleted } from "../adapters/privacy/identity";
import {
  validateRegistrationSetup,
  RegistrationError,
  type RegistrationFlow,
} from "../flows/guestRegistration/account";
import {
  accountIdentity,
  accountIdentityWithSession,
  publicProfile,
  type AuthEnv,
  type StoredProfile,
} from "../adapters/account/auth";
import { supporterViewerRef } from "../adapters/payments/supporterViewerRef";
import { accountSessionRef } from "../adapters/account/authTokens";
import { guestTokenHash } from "./guestSession";
import { D1ProfileWriter } from "../adapters/account/profileWrites";
import { avatarRoutes, deleteUnusedAvatars } from "./accountAvatars";
import { loginProviderRoutes } from "./loginProviderRoutes";
import { accountAuthRoutes } from "./accountAuthRoutes";
import { readProfileForm, parseProfileForm } from "./accountProfileInput";
import { prepareProfileAvatar } from "./accountProfileAvatar";
export type AccountRouteContext = Context<{
  Bindings: AuthEnv;
  Variables: { user: StoredProfile };
}>;
export const accountRoutes = new Hono<{ Bindings: AuthEnv; Variables: { user: StoredProfile } }>();
const error = (message: string) => ({ message });
// ゲストから連携した人の guest_ の ID を、ID を省いた初回設定で仮の ID に付け替えるか。
const setupUsernamePolicy: SetupUsernamePolicy = {
  replaceGuestUsername: false,
  isValidUsername: (username) => usernameSchema.safeParse(username).data === username,
};
function randomBelow(max: number) {
  return crypto.getRandomValues(new Uint32Array(1))[0]! % max;
}
// ID が決まっていなければ仮の ID を作り、ほかの人と重なったら作り直します。
async function saveWithUsername<T>(kept: string | null, save: (username: string) => Promise<T>) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await save(kept ?? createTemporaryUsername(randomBelow));
    } catch (err) {
      if (kept !== null || !isGuestUsernameCollision(err) || attempt >= temporaryUsernameAttempts)
        throw err;
    }
  }
}
accountRoutes.use("*", async (c, next) => {
  if (/\/(auth|account)(\/|$)/.test(new URL(c.req.url).pathname))
    c.header("Cache-Control", "no-store");
  await next();
});
accountRoutes.onError((err, c) => {
  if (err instanceof GuestLinkError) return c.json(error(err.message), 409);
  if (err instanceof RegistrationError)
    return c.json({ error: err.code, message: err.message }, err.status);
  console.error("Account request failed", err.name);
  return c.json(error("処理できませんでした。時間をおいてもう一度お試しください。"), 503);
});
accountRoutes.get("/account/session", async (c) => {
  const identity = await accountIdentityWithSession(c.req.raw, c.env);
  const user = identity?.user;
  if (identity && !identity.user.isAnonymous && identity.sessionId) {
    c.header(
      "X-Supporter-Viewer-Ref",
      await supporterViewerRef(c.env, identity.user.id, identity.sessionId),
    );
  }
  if (identity?.sessionId === null && identity.user.isAnonymous) {
    const hash = await guestTokenHash(c.req.raw);
    if (hash)
      c.header(
        "X-Room-Entry-Session-Ref",
        await accountSessionRef(c.env, "room-entry-guest", identity.user.id, hash),
      );
  }
  return c.json(accountSessionSchema.parse({ user: user ? publicProfile(user) : null }));
});
accountRoutes.route("/", avatarRoutes);
accountRoutes.route("/", accountAuthRoutes);
accountRoutes.route("/", loginProviderRoutes);
accountRoutes.use("/account/*", async (c, next) => {
  if (c.req.header("Origin") !== c.env.APP_ORIGIN)
    return c.json(error("操作元を確認できません。ページを開き直してください。"), 403);
  const user = await accountIdentity(c.req.raw, c.env);
  if (!user) return c.json(error("ログインしてください。"), 401);
  c.set("user", user);
  const now = Date.now();
  const key = `profile:${user.id}`;
  const row =
    await c.env.APP_DB.prepare(`INSERT INTO rateLimit (id, key, count, lastRequest) VALUES (?, ?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET count = CASE WHEN lastRequest < ? THEN 1 ELSE count + 1 END,
    lastRequest = CASE WHEN lastRequest < ? THEN excluded.lastRequest ELSE lastRequest END RETURNING count`)
      .bind(key, key, now, now - 60_000, now - 60_000)
      .first<{ count: number }>();
  if (row && row.count > 20) return c.json(error("変更が多すぎます。1分ほど待ってください。"), 429);
  await next();
});

accountRoutes.on(["POST", "PATCH"], "/account/:action", async (c) => {
  const action = c.req.param("action");
  if (
    !(
      (action === "setup" && c.req.method === "POST") ||
      (action === "profile" && c.req.method === "PATCH")
    )
  )
    return c.notFound();
  const user = c.get("user");
  if (user.isAnonymous) return c.json(error("ゲストは名前の変更画面を利用してください。"), 403);
  const registration =
    action === "setup" ? await validateRegistrationSetup(c.req.raw, c.env) : undefined;
  const expectedCompleted = action === "setup" ? 0 : 1;
  if (Number(Boolean(user.profileCompleted)) !== expectedCompleted)
    return c.json(error("設定状態が変わりました。ページを開き直してください。"), 409);
  const data = await readProfileForm(c, action);
  if (data instanceof Response) return data;
  const parsed = parseProfileForm(c, data, action);
  if (parsed instanceof Response) return parsed;
  const avatar = await prepareProfileAvatar(c, user, data);
  if (avatar instanceof Response) return avatar;
  return persistProfile(c, action, user, registration, expectedCompleted, data, parsed, avatar);
});
async function persistProfile(
  c: AccountRouteContext,
  action: string,
  user: StoredProfile,
  registration: RegistrationFlow | undefined,
  expectedCompleted: number,
  data: FormData,
  parsed: Exclude<ReturnType<typeof parseProfileForm>, Response>,
  avatar: Exclude<Awaited<ReturnType<typeof prepareProfileAvatar>>, Response>,
) {
  const { uploadedKey } = avatar;
  const publicProfileId = user.publicProfileId ?? crypto.randomUUID();
  const kept =
    parsed.input.username ?? keptSetupUsername(user.username ?? null, setupUsernamePolicy);
  let saved: StoredProfile | null;
  try {
    saved = await saveWithUsername(kept, (username) =>
      saveProfile(new D1ProfileWriter(c.env.APP_DB), {
        user,
        input: { name: parsed.input.name, username },
        details: parsed.details,
        ...avatar,
        publicProfileId,
        expectedCompleted,
        registration: registration
          ? { id: registration.id, session_id: registration.session_id }
          : undefined,
        consent: data.get("consentVersion") === legalVersion,
        uploadedKey,
        now: Date.now(),
      }),
    );
  } catch (err) {
    if (uploadedKey) {
      await finishAvatarUpload(c.env, user.id, uploadedKey);
      await c.env.OBJECT_STORAGE.delete(uploadedKey);
    }
    if (kept === null && isGuestUsernameCollision(err))
      return c.json(error("IDを用意できませんでした。時間をおいてもう一度お試しください。"), 503);
    if (err instanceof Error && /unique/i.test(err.message))
      return c.json(error("このIDはすでに使われています。"), 409);
    throw err;
  }
  if (uploadedKey) await finishAvatarUpload(c.env, user.id, uploadedKey);
  if (!saved) {
    if (uploadedKey) await c.env.OBJECT_STORAGE.delete(uploadedKey);
    if (await isDeleted(c.env.APP_DB, user.id))
      return c.json(error("アカウントは削除されました。"), 401);
    if (registration) await validateRegistrationSetup(c.req.raw, c.env);
    return c.json(error("設定が更新されています。ページを開き直してください。"), 409);
  }
  if (action === "setup" && !user.profileCompleted)
    await writeProfileCompletionUsage(c.env, user.id, c.req.raw);
  c.executionCtx.waitUntil(deleteUnusedAvatars(c.env));
  return c.json(publicProfile(saved));
}
