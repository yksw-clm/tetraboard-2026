import { expect, test } from "vitest";
import {
  ownProfileHeaderSchema,
  profileHeaderImageLimit,
  profileHeaderMetadataUrl,
  profileHeaderOperationId,
  publicProfileHeaderSchema,
  type ProfileHeaderOperation,
} from "@tetraboard/protocol/profile-header";
import { getPlayerProfileContract } from "@tetraboard/protocol";
import { maintainProfileHeaders } from "../src/adapters/payments/profileHeaderCleanup";
import { processDeletions } from "../src/flows/accountPurge/processDeletions";
import { requestDeletion } from "../src/flows/accountPurge/requestDeletion";
import { validProfileHeaderWebp } from "../src/routes/profileHeaderInput";
import { origin } from "./accountFixtures";
import { addEntitlement, profileIdFor, supporter } from "./avatarFrameFixtures";
import { db, env, paymentFixtures, supporterPath, webRequest } from "./paymentFixtures";

paymentFixtures();

const path = `${supporterPath}/profile-header`;
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (byte) => byte.charCodeAt(0));
const red = fromBase64(
  "UklGRjIAAABXRUJQVlA4TCUAAAAvr8RKAAfQkIaXpf8BAEX6/58i+p/63//+97///e9///vf/9ADAA==",
);
const blue = fromBase64(
  "UklGRjIAAABXRUJQVlA4TCUAAAAvr8RKAAdQnabUtP8BAEX6/58i+p/63//+97///e9///vf/9ADAA==",
);

type Account = Awaited<ReturnType<typeof supporter>>;
const bucket = env.OBJECT_STORAGE;
async function fixture() {
  const account = await supporter();
  const profileId = await profileIdFor(account.id);
  return { ...account, profileId, metadata: profileHeaderMetadataUrl(profileId) };
}
async function readOwner(account: Account, settings: Env = env) {
  const response = await webRequest(path, { headers: { Cookie: account.cookie } }, settings)
    .response;
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return ownProfileHeaderSchema.parse(await response.json());
}
async function operation(account: Account, action: ProfileHeaderOperation["action"] = "replace") {
  const { version, viewerRef } = await readOwner(account);
  return { version, viewerRef, action, operationId: profileHeaderOperationId(Date.now()) };
}
function save(
  account: Account,
  input: ProfileHeaderOperation,
  image: Uint8Array<ArrayBuffer> | null = red,
  settings: Env = env,
  source = origin,
) {
  const body = new FormData();
  body.set("operation", JSON.stringify(input));
  if (image) body.set("image", new Blob([image], { type: "image/webp" }), "picture.webp");
  return webRequest(
    path,
    { method: "POST", body, headers: { Origin: source, Cookie: account.cookie } },
    settings,
  ).response;
}

test("64 KiB を超える画像付き要求は共通上限で拒否されない", async () => {
  const owner = await fixture();
  const image = new Uint8Array(70 * 1024);
  image.set(red);
  const view = new DataView(image.buffer);
  view.setUint32(4, image.length - 8, true);
  view.setUint32(16, image.length - 20, true);
  expect(validProfileHeaderWebp(image)).toBe(true);
  expect((await save(owner, await operation(owner), image)).status).toBe(200);
  await expectBytes((await metadata(owner.metadata))!, image);
});

async function metadata(url: string, settings: Env = env) {
  const response = await webRequest(url, undefined, settings).response;
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return publicProfileHeaderSchema.parse(await response.json()).imageUrl;
}
async function expectBytes(url: string, expected: Uint8Array<ArrayBuffer>) {
  const response = await webRequest(url).response;
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe("image/webp");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(expected);
}

function storage(overrides: Partial<R2Bucket>): Env {
  return {
    ...env,
    OBJECT_STORAGE: new Proxy(bucket, {
      get(target, key: keyof R2Bucket) {
        const method = overrides[key] ?? target[key];
        return typeof method === "function" ? method.bind(target) : method;
      },
    }),
  };
}

function holdPuts(kind: "image" | "marker" = "image", loseResponse = false) {
  const waits = Array.from({ length: 3 }, () => ({
    started: Promise.withResolvers<string>(),
    release: Promise.withResolvers<void>(),
    stored: Promise.withResolvers<R2Object | null>(),
  }));
  let next = 0;
  const settings = storage({
    async put(key, image, options) {
      const marker = typeof image === "string";
      const wait = marker === (kind === "marker") ? waits[next++] : undefined;
      if (wait) {
        wait.started.resolve(key);
        await wait.release.promise;
      }
      const stored = await bucket.put(key, image, options);
      wait?.stored.resolve(stored);
      if (wait && loseResponse) throw new Error("the Worker did not receive the PUT result");
      return stored;
    },
  });
  return { waits, settings };
}

test("公開JSONは画像URLだけを返し、資格の終了・回復・無資格での削除を反映する", async () => {
  const owner = await fixture();
  const other = await fixture();
  const anonymous = await webRequest(path).response;
  expect(anonymous.status).toBe(401);
  expect(anonymous.headers.get("Cache-Control")).toBe("no-store");
  const input = await operation(owner);
  const session = await webRequest("/api/account/session", { headers: owner.headers }).response;
  expect(session.headers.get("X-Supporter-Viewer-Ref")).toBe(input.viewerRef);
  expect(await metadata(owner.metadata)).toBeNull();
  expect((await save(owner, input, red, env, "https://example.test")).status).toBe(403);
  expect(await (await save(other, input)).json()).toEqual({ code: "session_changed" });

  const saved = await save(owner, input);
  expect(saved.status).toBe(200);
  const state = ownProfileHeaderSchema.parse(await saved.json());
  expect(state).toMatchObject({ hasImage: true, canReplace: true });
  const url = (await metadata(owner.metadata))!;
  expect(url).toContain(`/api/players/${owner.profileId}/header/`);
  expect(url).not.toContain(state.version!);
  expect(url).not.toContain(input.operationId);
  await expectBytes(url, red);
  const head = await webRequest(url, { method: "HEAD" }).response;
  expect(head.status).toBe(200);
  expect(head.headers.get("Cache-Control")).toBe("no-store");
  expect(await head.text()).toBe("");
  expect(await metadata(other.metadata)).toBeNull();

  const profile = await webRequest(
    `/api/player-profile?source=profile&profileId=${owner.profileId}&game=four-reversi`,
  ).response;
  expect(profile.status).toBe(200);
  expect(getPlayerProfileContract.response.parse(await profile.json())).toMatchObject({
    profileId: owner.profileId,
  });

  await db
    .prepare("UPDATE payment_subscriptions SET member_until_ms=0 WHERE subscription_id=?")
    .bind(owner.contract)
    .run();
  expect(await metadata(owner.metadata)).toBeNull();
  const expired = await webRequest(url).response;
  expect(expired.status).toBe(404);
  expect(expired.headers.get("Cache-Control")).toBe("no-store");
  expect(await readOwner(owner)).toMatchObject({
    hasImage: true,
    canReplace: false,
    version: state.version,
  });
  expect((await save(owner, await operation(owner), blue)).status).toBe(403);

  await addEntitlement(owner.id, `${owner.contract}_rejoined`);
  expect(await metadata(owner.metadata)).toBe(url);
  await db
    .prepare("UPDATE payment_subscriptions SET member_until_ms=0 WHERE account_id=?")
    .bind(owner.id)
    .run();
  expect(
    (await save(owner, await operation(owner, "remove"), null, { ...env, STRIPE_SECRET_KEY: "" }))
      .status,
  ).toBe(200);
  expect(await readOwner(owner)).toMatchObject({ hasImage: false, canReplace: false });
  expect(await metadata(owner.metadata)).toBeNull();
  await addEntitlement(owner.id, `${owner.contract}_again`);
  expect(await metadata(owner.metadata)).toBeNull();
  expect((await save(owner, input)).status).toBe(409);
});

test("R2失敗とD1確定失敗は旧画像を保ち、同一操作の応答消失を再送できる", async () => {
  const owner = await fixture();
  const original = await operation(owner);
  expect((await save(owner, original)).status).toBe(200);
  const oldUrl = (await metadata(owner.metadata))!;
  const change = await operation(owner);
  const failing = storage({
    async put() {
      throw new Error("test R2 write failure");
    },
  });
  expect((await save(owner, change, blue, failing)).status).toBe(503);
  await expectBytes(oldUrl, red);
  expect((await save(owner, change, red)).status).toBe(409);
  await db
    .prepare(`CREATE TRIGGER test_header_commit_failure
    BEFORE UPDATE ON profile_headers WHEN NEW.account_id='${owner.id}'
    BEGIN SELECT RAISE(ABORT, 'test commit failure'); END`)
    .run();
  try {
    expect((await save(owner, change, blue)).status).toBe(503);
    await expectBytes(oldUrl, red);
  } finally {
    await db.prepare("DROP TRIGGER test_header_commit_failure").run();
  }
  const first = await save(owner, change, blue);
  expect(first.status).toBe(200);
  const after = await save(owner, change, blue);
  expect(after.status).toBe(200);
  expect(await after.json()).toEqual(await first.json());
  await expectBytes((await metadata(owner.metadata))!, blue);
  expect((await webRequest(oldUrl).response).status).toBe(404);
  expect((await save(owner, original)).status).toBe(409);

  const expiredAt = Date.now() - 20 * 60_000;
  const agedOperationId = profileHeaderOperationId(expiredAt);
  await db
    .prepare(
      "UPDATE profile_header_operations SET operation_id=?, expires_at_ms=? WHERE account_id=? AND operation_id=?",
    )
    .bind(agedOperationId, expiredAt + 10 * 60_000, owner.id, change.operationId)
    .run();
  await db
    .prepare("UPDATE payment_subscriptions SET member_until_ms=0 WHERE account_id=?")
    .bind(owner.id)
    .run();
  const replay = await save(owner, { ...change, operationId: agedOperationId }, blue);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toMatchObject({ hasImage: true, canReplace: false });
});

test("同一操作の遅着 PUT は、次の版を期待する作業中の予約を取り消さない", async () => {
  const owner = await fixture();
  const {
    settings,
    waits: [first, duplicate, subsequent],
  } = holdPuts();
  const initial = await operation(owner);
  const a1 = save(owner, initial, red, settings);
  const a1Key = await first!.started.promise;
  const a2 = save(owner, initial, red, settings);
  expect(await duplicate!.started.promise).toBe(a1Key);
  first!.release.resolve();
  expect((await a1).status).toBe(200);
  const second = save(owner, await operation(owner), blue, settings);
  expect(await subsequent!.started.promise).not.toBe(a1Key);
  duplicate!.release.resolve();
  expect((await a2).status).toBe(200);
  subsequent!.release.resolve();
  expect((await second).status).toBe(200);
  await expectBytes((await metadata(owner.metadata))!, blue);
});

test("本人削除後に遅着したマーカーは画素を書かず巡回で回収される", async () => {
  const owner = await fixture();
  const other = await fixture();
  expect((await save(other, await operation(other), blue)).status).toBe(200);
  const otherUrl = (await metadata(other.metadata))!;
  expect((await save(owner, await operation(owner))).status).toBe(200);
  const current = (await metadata(owner.metadata))!;
  const {
    settings,
    waits: [held],
  } = holdPuts("marker");
  const pending = save(owner, await operation(owner), blue, settings);
  const lateKey = await held!.started.promise;

  expect((await save(owner, await operation(owner, "remove"), null)).status).toBe(200);
  await expireUpload(lateKey);
  await maintainProfileHeaders(env);
  expect(await bucket.head(lateKey)).toBeNull();
  expect((await webRequest(current).response).status).toBe(404);

  held!.release.resolve();
  expect((await pending).status).toBe(409);
  expect(await bucket.head(lateKey)).toMatchObject({ httpMetadata: { contentType: "text/plain" } });
  expect(await metadata(owner.metadata)).toBeNull();

  await maintainProfileHeaders(env);
  await maintainProfileHeaders(env);
  expect(await bucket.head(lateKey)).toBeNull();
  await expectBytes(otherUrl, blue);
});

function completion(accountId: string) {
  return db
    .prepare("SELECT completed_at_ms FROM deleted_accounts WHERE id=?")
    .bind(accountId)
    .first<number | null>("completed_at_ms");
}
function expireUpload(key: string) {
  return db
    .prepare("UPDATE profile_header_operations SET write_lease_until_ms=0 WHERE object_key=?")
    .bind(key)
    .run();
}

test("退会は進行中 PUT の応答と R2 削除の成功まで処理中に残る", async () => {
  const owner = await fixture();
  expect((await save(owner, await operation(owner))).status).toBe(200);
  const current = (await metadata(owner.metadata))!;
  const {
    settings,
    waits: [held],
  } = holdPuts();
  const pending = save(owner, await operation(owner), blue, settings);
  const key = await held!.started.promise;

  expect(await requestDeletion(env, owner.id, crypto.randomUUID())).toBe(true);
  await processDeletions(env, owner.id);
  expect(await completion(owner.id)).toBeNull();
  expect((await webRequest(current).response).status).toBe(404);
  // Migration also fences a Worker whose completion SQL predates profile headers.
  await db.prepare("UPDATE deleted_accounts SET completed_at_ms=2 WHERE id=?").bind(owner.id).run();
  expect(await completion(owner.id)).toBeNull();

  held!.release.resolve();
  expect((await pending).status).toBe(409);
  expect(await bucket.head(key)).not.toBeNull();
  await processDeletions(
    storage({
      async delete() {
        throw new Error("test R2 delete failure");
      },
    }),
    owner.id,
  );
  expect(await completion(owner.id)).toBeNull();
  await processDeletions(env, owner.id);
  expect(await bucket.head(key)).toBeNull();
  expect(await completion(owner.id)).toEqual(expect.any(Number));
});

test("期限越えの退会完了後は Worker がPUT結果を失っても画素を保存できない", async () => {
  const owner = await fixture();
  const {
    settings,
    waits: [held],
  } = holdPuts("image", true);
  const pending = save(owner, await operation(owner), blue, settings);
  const key = await held!.started.promise;
  expect(await bucket.head(key)).toMatchObject({ httpMetadata: { contentType: "text/plain" } });
  expect(await requestDeletion(env, owner.id, crypto.randomUUID())).toBe(true);
  await expireUpload(key);
  await processDeletions(env, owner.id);
  const completed = await completion(owner.id);
  expect(completed).toEqual(expect.any(Number));
  expect(await bucket.head(key)).toBeNull();

  held!.release.resolve();
  expect(await held!.stored.promise).toBeNull();
  expect(await bucket.head(key)).toBeNull();
  expect((await pending).status).toBe(503);
  expect(await completion(owner.id)).toBe(completed);
  expect(await metadata(owner.metadata)).toBeNull();
});

test("画像の読み出し中に資格が終わるとバイトを返さず、画像障害はプロフィール本文から独立する", async () => {
  const owner = await fixture();
  const change = await operation(owner);
  expect((await save(owner, change)).status).toBe(200);
  const url = (await metadata(owner.metadata))!;
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const settings = storage({
    async get(key) {
      const file = await bucket.get(key);
      if (!file) return null;
      return new Proxy(file, {
        get(target, property) {
          if (property === "arrayBuffer")
            return async () => {
              started.resolve();
              await release.promise;
              return target.arrayBuffer();
            };
          return Reflect.get(target, property);
        },
      });
    },
  });
  const delayed = webRequest(url, undefined, settings).response;
  await started.promise;
  await db
    .prepare("UPDATE payment_subscriptions SET member_until_ms=0 WHERE account_id=?")
    .bind(owner.id)
    .run();
  release.resolve();
  expect((await delayed).status).toBe(404);
  await addEntitlement(owner.id, `${owner.contract}_rejoined`);

  const failing = storage({
    async head() {
      throw new Error("test R2 read failure");
    },
  });
  const failure = await webRequest(owner.metadata, undefined, failing).response;
  expect(failure.status).toBe(503);
  expect(failure.headers.get("Cache-Control")).toBe("no-store");
  expect(
    (
      await webRequest(
        `/api/player-profile?source=profile&profileId=${owner.profileId}&game=four-reversi`,
        undefined,
        failing,
      ).response
    ).status,
  ).toBe(200);
  const restored = { ...env, OAUTH_WRITE_DB_ID: crypto.randomUUID() } as Env;
  expect(await metadata(owner.metadata, restored)).toBeNull();
  expect((await webRequest(url, undefined, restored).response).status).toBe(404);
  expect((await save(owner, await operation(owner, "remove"), null, restored)).status).toBe(503);
  await maintainProfileHeaders(restored);
  await expectBytes(url, red);
});

test("Workerは寸法・長さ・メタデータ・アニメーションを検査し、不正画像を保存しない", async () => {
  expect(validProfileHeaderWebp(red)).toBe(true);
  const wrongWidth = red.slice();
  wrongWidth[21] ^= 1;
  const extra = (...label: number[]) => {
    const image = new Uint8Array(red.length + 8);
    image.set(red);
    image.set(label, red.length);
    new DataView(image.buffer).setUint32(4, image.length - 8, true);
    return image;
  };
  const owner = await fixture();
  const input = await operation(owner);
  for (const invalid of [
    wrongWidth,
    red.slice(0, -1),
    extra(69, 88, 73, 70),
    extra(65, 78, 73, 77),
    new Uint8Array(profileHeaderImageLimit + 1),
  ]) {
    expect(validProfileHeaderWebp(invalid)).toBe(false);
    const response = await save(owner, input, invalid);
    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  }
  expect(await metadata(owner.metadata)).toBeNull();
});

test("PUT中に本人セッションを失効させると、画像は確定せず期限後に回収される", async () => {
  const owner = await fixture();
  const {
    settings,
    waits: [held],
  } = holdPuts();
  const pending = save(owner, await operation(owner), red, settings);
  const key = await held!.started.promise;
  await db.prepare("DELETE FROM session WHERE userId=?").bind(owner.id).run();
  held!.release.resolve();
  expect((await pending).status).toBe(409);
  expect(await metadata(owner.metadata)).toBeNull();
  expect(await bucket.head(key)).not.toBeNull();

  await db
    .prepare("UPDATE profile_header_operations SET expires_at_ms=0 WHERE account_id=?")
    .bind(owner.id)
    .run();
  await maintainProfileHeaders(env);
  expect(await bucket.head(key)).toBeNull();
  expect(await metadata(owner.metadata)).toBeNull();
});

test("寸法やチャンクが正しくても、復号できない差し替えは旧画像を保持する", async () => {
  const owner = await fixture();
  expect((await save(owner, await operation(owner))).status).toBe(200);
  const oldUrl = (await metadata(owner.metadata))!;
  const damaged = blue.slice();
  damaged.fill(0xff, 25, damaged.length - 1);
  expect(validProfileHeaderWebp(damaged)).toBe(true);
  const response = await save(owner, await operation(owner), damaged);
  expect(response.status).toBe(400);
  expect(await metadata(owner.metadata)).toBe(oldUrl);
  await expectBytes(oldUrl, red);
});
