import { ownProfileHeaderRoutes } from "./profileHeaderRoutes";
import { supporterMembership } from "@tetraboard/context-payments";
import { Hono } from "hono";
import {
  supporterAvatarFrameInput,
  supporterBadgeVisibilityInput,
  supporterBadgeVisibilityPath,
  supporterCancellationInput,
  supporterCheckoutInput,
  type SupporterAvatarFrame,
  type SupporterManagement,
  type SupporterMembership,
} from "@tetraboard/protocol";
import { z } from "zod";
import { accountIdentityWithSession, accountSessionIdentity } from "../adapters/account/auth";
import {
  readConfiguredSupporterMemberships,
  readSupporterEntitlements,
} from "../adapters/payments/paymentMemberships";
import {
  readSupporterAvatarFrame,
  saveSupporterAvatarFrame,
} from "../adapters/payments/supporterAvatarFrame";

import {
  connectSupporter,
  supporterWritesAvailable,
  validSupporterSession,
} from "../adapters/payments/supporterAccess";
import { startSupporterCheckout } from "../adapters/payments/supporterCheckout";
import { supporterOffer } from "../adapters/payments/supporterOffer";
import { supporterViewerRef } from "../adapters/payments/supporterViewerRef";
import {
  acceptCancellation,
  cancellationView,
  localCancellationView,
  validPortalToken,
} from "../adapters/payments/supporterManagement";
import {
  managedSubscription,
  cancellationScope,
  checkManagementContract,
} from "../adapters/payments/supporterContracts";
import { reconcileCancellation } from "../adapters/payments/supporterCancellation";
import { openCardUpdate } from "../adapters/payments/supporterPortal";
import { readBoardJson } from "./boardInput";
import {
  readBadgeVisibility,
  readSupporterBadgeMonths,
  saveBadgeVisibility,
} from "../adapters/payments/supporterBadges";

export const paymentAccountRoutes = new Hono<{ Bindings: Env }>();

const supporterStateUnavailable = { message: "サポーターの状態を確認できませんでした。" };

paymentAccountRoutes.onError((_error, c) => {
  c.header("Cache-Control", "no-store");
  return c.json(supporterStateUnavailable, 503);
});

paymentAccountRoutes.get("/account/supporter", async (c) => {
  c.header("Cache-Control", "no-store");
  const identity = await accountIdentityWithSession(c.req.raw, c.env);
  if (!identity) return c.json({ message: "ログインしてください。" }, 401);
  const { user, sessionId } = identity;

  const now = Date.now();
  const memberships = user.isAnonymous
    ? null
    : await readConfiguredSupporterMemberships(c.env, [user.id], now);
  const membership = memberships?.get(user.id) ?? supporterMembership([], false, now);
  const months = membership.active
    ? await readSupporterBadgeMonths(c.env, user.id).catch(() => null)
    : null;
  return c.json({
    active: membership.active,
    until: membership.until === null ? null : new Date(membership.until).toISOString(),
    cancelAtPeriodEnd: membership.cancelAtPeriodEnd,
    firstPaidAt:
      membership.firstPaidAt === null ? null : new Date(membership.firstPaidAt).toISOString(),
    ...(months === null ? {} : { supporterBadgeMonths: months }),
    ...(!user.isAnonymous && sessionId
      ? { viewerRef: await supporterViewerRef(c.env, user.id, sessionId) }
      : {}),
  } satisfies SupporterMembership);
});

const supporterBase = "/account/supporter";
const supporterUnavailable = {
  code: "unavailable",
  message: "サポーターの契約を確認できませんでした。",
};
const supporterSessionRequired = { code: "unauthorized", message: "ログインしてください。" };

paymentAccountRoutes.use(`${supporterBase}/*`, async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (c.req.method === "POST" && c.req.header("Origin") !== c.env.APP_ORIGIN)
    return c.json({ code: "wrong_origin" }, 403);
  await next();
});

paymentAccountRoutes.route("/", ownProfileHeaderRoutes);

paymentAccountRoutes.get(supporterBadgeVisibilityPath, async (c) => {
  const identity = await accountSessionIdentity(c.req.raw, c.env, { refresh: false });
  if (!identity) return c.json(supporterSessionRequired, 401);
  const { user, sessionId } = identity;
  const view = await readBadgeVisibility(
    c.env,
    { accountId: user.id, sessionId },
    await supporterViewerRef(c.env, user.id, sessionId),
  );
  return view ? c.json(view) : c.json(supporterSessionRequired, 401);
});

paymentAccountRoutes.post(supporterBadgeVisibilityPath, async (c) => {
  const identity = await accountSessionIdentity(c.req.raw, c.env, { refresh: false });
  if (!identity) return c.json(supporterSessionRequired, 401);
  const input = supporterBadgeVisibilityInput.safeParse(await readBoardJson(c.req.raw, 4096));
  if (!input.success) return c.json({ code: "invalid_input" }, 400);
  const { user, sessionId } = identity;
  const owner = { accountId: user.id, sessionId };
  if (input.data.viewerRef !== (await supporterViewerRef(c.env, user.id, sessionId)))
    return c.json({ code: "session_changed" }, 409);
  if (!(await saveBadgeVisibility(c.env, owner, input.data)))
    return c.json({ code: "badge_visibility_conflict" }, 409);
  return c.body(null, 204);
});

paymentAccountRoutes.get(`${supporterBase}/avatar-frame`, async (c) => {
  const identity = await accountIdentityWithSession(c.req.raw, c.env);
  if (!identity) return c.json(supporterSessionRequired, 401);
  const { user, sessionId } = identity;
  if (user.isAnonymous || !sessionId)
    return c.json({ available: false, enabled: false } satisfies SupporterAvatarFrame);

  const entitled = await readSupporterEntitlements(c.env, [user.id], Date.now());
  const enabled = await readSupporterAvatarFrame(c.env.APP_DB, user.id);
  const viewerRef = await supporterViewerRef(c.env, user.id, sessionId);
  return c.json({
    available: entitled.has(user.id),
    enabled,
    viewerRef,
  } satisfies SupporterAvatarFrame);
});

paymentAccountRoutes.post(`${supporterBase}/avatar-frame`, async (c) => {
  const identity = await accountIdentityWithSession(c.req.raw, c.env);
  if (!identity) return c.json(supporterSessionRequired, 401);
  const input = supporterAvatarFrameInput.safeParse(await readBoardJson(c.req.raw, 4096));
  if (!input.success) return c.json({ code: "invalid_input" }, 400);
  const { user, sessionId } = identity;
  const forbidden = { message: "金色の枠の設定を変更できません。" };
  if (user.isAnonymous || !sessionId) return c.json(forbidden, 403);

  const viewerRef = await supporterViewerRef(c.env, user.id, sessionId);
  if (input.data.viewerRef !== viewerRef) return c.json({ code: "session_changed" }, 409);
  if (!(await supporterWritesAvailable(c.env))) return c.json(supporterStateUnavailable, 503);
  const entitled = await readSupporterEntitlements(c.env, [user.id], Date.now());
  if (!entitled.has(user.id)) return c.json(forbidden, 403);
  const { enabled } = input.data;
  if (!(await saveSupporterAvatarFrame(c.env, { accountId: user.id, sessionId }, enabled))) {
    if (!(await supporterWritesAvailable(c.env))) return c.json(supporterStateUnavailable, 503);
    return c.json(forbidden, 403);
  }
  return c.json({ available: true, enabled, viewerRef } satisfies SupporterAvatarFrame);
});

async function managementIdentity(request: Request, env: Env) {
  const identity = await accountSessionIdentity(request, env, { refresh: false });
  return identity && { accountId: identity.user.id, sessionId: identity.sessionId };
}

paymentAccountRoutes.get(`${supporterBase}/offer`, async (c) => {
  const identity = await managementIdentity(c.req.raw, c.env);
  const offer = await supporterOffer(c.env, identity);
  return c.json(
    identity
      ? {
          ...offer,
          viewerRef: await supporterViewerRef(c.env, identity.accountId, identity.sessionId),
        }
      : offer,
  );
});

paymentAccountRoutes.post(`${supporterBase}/checkout`, async (c) => {
  const identity = await managementIdentity(c.req.raw, c.env);
  if (!identity) return c.json(supporterSessionRequired, 401);
  const viewerRef = await supporterViewerRef(c.env, identity.accountId, identity.sessionId);
  try {
    const input = supporterCheckoutInput.safeParse(await readBoardJson(c.req.raw, 4096));
    if (!input.success) return c.json({ code: "invalid_input", viewerRef }, 400);
    const result = await startSupporterCheckout(c.env, identity, input.data);
    if (result.code === "ready") return c.json({ url: result.url, viewerRef });
    if (result.code === "processing") {
      c.header("Retry-After", "10");
      return c.json({ ...result, viewerRef }, 202);
    }
    return c.json({ ...result, viewerRef }, result.code === "unavailable" ? 503 : 409);
  } catch {
    return c.json({ ...supporterStateUnavailable, viewerRef }, 503);
  }
});

paymentAccountRoutes.get(`${supporterBase}/cancel`, async (c) => {
  const identity = await managementIdentity(c.req.raw, c.env);
  if (!identity || !(await validSupporterSession(c.env, identity)))
    return c.json(supporterSessionRequired, 401);
  const viewerRef = await supporterViewerRef(c.env, identity.accountId, identity.sessionId);
  const scope = await cancellationScope(c.env);
  if (!scope) return c.json({ ...supporterUnavailable, viewerRef }, 503);
  const management = await checkManagementContract(c.env, identity.accountId);
  const view =
    management.status === "matched" && management.target !== "review"
      ? await cancellationView(management.connection, identity, management.target)
      : ((await localCancellationView(scope, identity, management.status === "offline")) ??
        (management.status === "matched"
          ? await cancellationView(management.connection, identity, "review")
          : null));
  if (!(await validSupporterSession(c.env, identity))) return c.json(supporterSessionRequired, 401);
  if (!view) return c.json({ ...supporterUnavailable, viewerRef }, 503);
  return c.json({ ...view, viewerRef });
});

paymentAccountRoutes.post(`${supporterBase}/cancel`, async (c) => {
  const identity = await managementIdentity(c.req.raw, c.env);
  if (!identity || !(await validSupporterSession(c.env, identity)))
    return c.json(supporterSessionRequired, 401);
  const viewerRef = await supporterViewerRef(c.env, identity.accountId, identity.sessionId);
  const input = supporterCancellationInput.safeParse(await readBoardJson(c.req.raw, 4096));
  if (!input.success) return c.json({ code: "invalid_input", viewerRef }, 400);
  if (!(await supporterWritesAvailable(c.env)))
    return c.json({ ...supporterUnavailable, viewerRef }, 503);
  const scope = await cancellationScope(c.env);
  if (!scope) return c.json({ ...supporterUnavailable, viewerRef }, 503);
  const management = await checkManagementContract(c.env, identity.accountId);
  if (
    management.status === "rejected" ||
    (management.status === "matched" && (!management.target || management.target === "review"))
  )
    return c.json({ code: "review", viewerRef }, 409);
  const target =
    management.status === "matched" && management.target !== "review" ? management.target : null;
  const receipt = await acceptCancellation(scope, identity, input.data.confirmationToken, target);
  if (!receipt) return c.json({ code: "confirmation_required", viewerRef }, 409);

  let view: SupporterManagement | null = null;
  try {
    if (management.status === "matched") {
      const { connection } = management;
      await reconcileCancellation(connection, receipt);
      const current = await managedSubscription(connection, identity.accountId);
      if (current && current !== "review" && current.subscription.id === receipt.subscription_id)
        view = await cancellationView(connection, identity, current);
    }
  } catch {
    // A failed provider check cannot undo the committed receipt.
  }
  view ??= await localCancellationView(scope, identity, management.status === "offline");
  if (!(await validSupporterSession(c.env, identity))) return c.json(supporterSessionRequired, 401);
  if (!view) return c.json({ ...supporterUnavailable, viewerRef }, 503);
  if (view.state === "pending") c.header("Retry-After", "10");
  return c.json({ ...view, viewerRef }, view.state === "pending" ? 202 : 200);
});

paymentAccountRoutes.post(`${supporterBase}/portal`, async (c) => {
  const identity = await managementIdentity(c.req.raw, c.env);
  if (!identity || !(await validSupporterSession(c.env, identity)))
    return c.json(supporterSessionRequired, 401);
  const viewerRef = await supporterViewerRef(c.env, identity.accountId, identity.sessionId);
  const input = z.strictObject({}).safeParse(await readBoardJson(c.req.raw, 4096));
  if (!input.success) return c.json({ code: "invalid_input", viewerRef }, 400);
  if (!(await supporterWritesAvailable(c.env)))
    return c.json({ ...supporterUnavailable, viewerRef }, 503);
  const connection = await connectSupporter(c.env);
  if (!connection) return c.json({ ...supporterUnavailable, viewerRef }, 503);
  const target = await managedSubscription(connection, identity.accountId);
  if (!target || target === "review") return c.json({ code: "review", viewerRef }, 409);
  const token = c.req.header("X-Supporter-Confirmation");
  if (!token || !(await validPortalToken(connection, identity, target, token)))
    return c.json({ code: "confirmation_required", viewerRef }, 409);
  const url = await openCardUpdate(connection, identity, target);
  return url ? c.json({ url, viewerRef }) : c.json({ code: "review", viewerRef }, 409);
});
