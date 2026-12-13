import { env, exports } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { accountProfileSchema } from "@tetraboard/protocol";
import { legalVersion } from "@tetraboard/protocol/privacy";
import { accountFixture, origin } from "./accountFixtures";
import { AcceptedGameRequest } from "./acceptedGameRequest";

type Account = Awaited<ReturnType<typeof accountFixture>>;

async function submit(user: Account, fields: Record<string, string>, method = "POST") {
  const data = new FormData();
  for (const [key, value] of Object.entries({ avatarAction: "keep", ...fields }))
    data.set(key, value);
  const encoded = new Request(`${origin}/api/account/${method === "POST" ? "setup" : "profile"}`, {
    method,
    headers: { Cookie: user.cookie, Origin: origin },
    body: data,
  });
  return exports.default.fetch(
    new AcceptedGameRequest(encoded.url, {
      method,
      headers: encoded.headers,
      body: await encoded.arrayBuffer(),
    }),
  );
}
const setup = (user: Account, fields: Record<string, string> = {}) =>
  submit(user, { name: "はじめて", consentVersion: legalVersion, ...fields });
const usernameOf = async (id: string) =>
  (
    await env.APP_DB.prepare("SELECT username FROM user WHERE id=?")
      .bind(id)
      .first<{ username: string | null }>()
  )?.username;
// 仮の ID の 6 桁を決めるために、乱数の値を順に返します。
function fixRandom(values: number[]) {
  const original = crypto.getRandomValues.bind(crypto);
  return vi.spyOn(crypto, "getRandomValues").mockImplementation(((array: Uint32Array) => {
    if (array instanceof Uint32Array && array.length === 1 && values.length > 0) {
      array[0] = values.shift()!;
      return array;
    }
    return original(array);
  }) as typeof crypto.getRandomValues);
}

afterEach(() => {
  vi.restoreAllMocks();
});

test("初回設定で ID を省くと tetra_ と数字 6 桁の仮の ID を付け、あとで変えられる", async () => {
  const user = await accountFixture(false);
  const created = await setup(user);
  expect(created.status).toBe(200);
  const profile = accountProfileSchema.parse(await created.json());
  expect(profile).toMatchObject({ name: "はじめて", profileCompleted: true });
  expect(profile.username).toMatch(/^tetra_\d{6}$/);
  expect(await usernameOf(user.id)).toBe(profile.username);

  const changed = await submit(user, { name: "はじめて", username: "my_new_id" }, "PATCH");
  expect(changed.status).toBe(200);
  expect(await usernameOf(user.id)).toBe("my_new_id");
});

test("仮の ID がほかの人と重なったら作り直し、5 回重なったら 503 にする", async () => {
  const taken = await accountFixture(false);
  fixRandom([123]);
  expect((await setup(taken)).status).toBe(200);
  expect(await usernameOf(taken.id)).toBe("tetra_000123");

  const user = await accountFixture(false);
  fixRandom([1_000_123, 2_000_123, 456]);
  expect((await setup(user)).status).toBe(200);
  expect(await usernameOf(user.id)).toBe("tetra_000456");

  const unlucky = await accountFixture(false);
  fixRandom([123, 123, 123, 123, 123]);
  const failed = await setup(unlucky);
  expect(failed.status).toBe(503);
  expect(await usernameOf(unlucky.id)).toBeNull();
});

test("ゲストから連携した人が ID を省くと、guest_ の ID を仮の ID に付け替える", async () => {
  const user = await accountFixture(false);
  const guestUsername = `guest_${crypto.randomUUID().replaceAll("-", "").slice(0, 14)}`;
  await env.APP_DB.prepare("UPDATE user SET username=? WHERE id=?")
    .bind(guestUsername, user.id)
    .run();
  expect((await setup(user)).status).toBe(200);
  expect(await usernameOf(user.id)).toMatch(/^tetra_\d{6}$/);

  const legacy = await accountFixture(false);
  await env.APP_DB.prepare("UPDATE user SET username='old_player' WHERE id=?")
    .bind(legacy.id)
    .run();
  expect((await setup(legacy)).status).toBe(200);
  expect(await usernameOf(legacy.id)).toBe("old_player");
});

test("ID を送れば今までどおり使い、省けるのは初回設定だけ", async () => {
  const user = await accountFixture(false);
  expect((await setup(user, { username: "Chosen_ID" })).status).toBe(200);
  expect(await usernameOf(user.id)).toBe("chosen_id");
  expect((await submit(user, { name: "あとで" }, "PATCH")).status).toBe(400);

  const other = await accountFixture(false);
  expect((await setup(other, { username: "chosen_id" })).status).toBe(409);
  expect((await setup(other, { name: "" })).status).toBe(400);
  expect(await usernameOf(other.id)).toBeNull();
});
