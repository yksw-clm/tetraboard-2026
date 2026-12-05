import {
  avatarFramesBatchSize,
  avatarFramesHeader,
  avatarFramesHeaders,
  avatarPresets,
  tiedWinnerAvatarFrames,
} from "@tetraboard/protocol";
import { expect, test } from "vitest";
import { writeMatch } from "../src/flows/matchSave/snapshot";
import { markGoogleSession } from "./accountFixtures";
import { batchFrames, profileIdFor, supporter } from "./avatarFrameFixtures";
import { humanFixtureRecord } from "./matchFixtures";
import {
  db,
  env,
  markDeleted,
  paymentFixtures,
  stripeAccountId,
  webRequest,
} from "./paymentFixtures";
import { post, registered } from "./supporterOperationFixtures";

paymentFixtures();

async function setFrame(account: Awaited<ReturnType<typeof registered>>, enabled: boolean) {
  const response = await webRequest("/api/account/supporter/avatar-frame", {
    headers: { Cookie: account.cookie },
  }).response;
  const { viewerRef } = await response.json<{ viewerRef: string }>();
  return post(account, "avatar-frame", { enabled, viewerRef });
}

test("公開の一括照合は媒体をまたいで現在の本人を解決し、枠だけを返す", async () => {
  const active = await supporter();
  const optedOut = await supporter();
  const expired = await supporter();
  const retired = await supporter();
  const guest = await supporter();
  const explicit = await supporter();
  expect((await setFrame(optedOut, false)).status).toBe(200);
  expect((await setFrame(explicit, true)).status).toBe(200);
  await db.batch([
    db
      .prepare("UPDATE payment_subscriptions SET member_until_ms=0 WHERE account_id=?")
      .bind(expired.id),
    db.prepare("UPDATE user SET isAnonymous=1 WHERE id=?").bind(guest.id),
  ]);
  await markDeleted(retired.id);

  const record = humanFixtureRecord(active.id, 1);
  await writeMatch(db, record);
  const claimed = record.participants[1]!;
  await db
    .prepare(`INSERT INTO match_participant_accounts
    (match_id, player_id, account_id, room_id, instance_id, state, accepted_at_ms, retry_at_ms)
    VALUES (?, ?, ?, ?, ?, 'applied', 0, 0)`)
    .bind(record.id, claimed.id, explicit.id, record.roomId, record.instanceId)
    .run();
  const match = { source: "match", matchId: record.id, playerId: claimed.id } as const;
  const result = {
    ...match,
    source: "result",
    roomId: record.roomId,
    instanceId: record.instanceId,
  } as const;
  const tournamentId = 101;
  const draftId = 102;
  for (const id of [tournamentId, draftId]) {
    await db
      .prepare(`INSERT INTO tournaments
      (key,public_id,name,starts_at_ms,ends_at_ms,published,created_at_ms,updated_at_ms)
      VALUES (?, ?, '公開範囲の確認', 1, 2, ?, 0, 0)`)
      .bind(crypto.randomUUID(), id, Number(id === tournamentId))
      .run();
  }
  await db
    .prepare("INSERT INTO lobby_chat_senders(account_id, public_id) VALUES (?, ?)")
    .bind(active.id, crypto.randomUUID())
    .run();
  async function chatMessage(tournamentId: number | null, sentAtMs = Date.now()) {
    const id = crypto.randomUUID();
    await db
      .prepare(`INSERT INTO lobby_chat_messages
        (id,account_id,body,sent_at_ms,request_id,body_hash,tournament_id) VALUES (?,?,'投稿',?,?,'hash',?)`)
      .bind(id, active.id, sentAtMs, crypto.randomUUID(), tournamentId)
      .run();
    return id;
  }
  const chat = {
    source: "chat",
    messageId: await chatMessage(tournamentId),
    tournamentId,
  } as const;
  const oldLobby = { ...chat, messageId: await chatMessage(null) };
  const draft = { ...chat, tournamentId: draftId, messageId: await chatMessage(draftId) };
  const expiredMessage = { ...chat, messageId: await chatMessage(tournamentId, 0) };
  const profiles = await Promise.all(
    [active, optedOut, expired, retired, guest, explicit].map(async ({ id }) => ({
      source: "profile" as const,
      profileId: await profileIdFor(id),
    })),
  );
  const response = await batchFrames([
    ...profiles,
    profiles[0]!,
    match,
    result,
    { ...result, instanceId: crypto.randomUUID() },
    { ...match, playerId: record.participants[2]!.id },
    chat,
    { ...chat, tournamentId: draftId },
    oldLobby,
    draft,
    expiredMessage,
  ]);
  const gold = { avatarFrame: "gold" };
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual([
    gold,
    {},
    {},
    {},
    {},
    gold,
    gold,
    gold,
    gold,
    {},
    {},
    gold,
    {},
    {},
    {},
    {},
  ]);

  const disabledEnvironment = await batchFrames([profiles[0]!], {
    ...env,
    PAYMENT_ACCOUNT_SETUP_ID: stripeAccountId,
  });
  expect(await disabledEnvironment.json()).toEqual([{}]);
  const overLimit = await batchFrames(
    Array.from({ length: avatarFramesBatchSize + 1 }, () => profiles[0]!),
  );
  expect(overLimit.status).toBe(400);
});

test("大会一覧の同率優勝と管理ユーザーの応答は新クライアントにだけ枠を含める", async () => {
  const active = await supporter();
  const plain = await registered();
  const key = crypto.randomUUID();
  const tournamentId = Math.floor(Date.now() / 1000);
  await db
    .prepare(`INSERT INTO tournaments
    (key,public_id,name,starts_at_ms,ends_at_ms,published,finalized_at_ms,created_at_ms,updated_at_ms)
    VALUES (?,?,'テスト大会',1000,2000,1,3000,0,0)`)
    .bind(key, tournamentId)
    .run();
  for (const account of [active, plain]) {
    const entry = crypto.randomUUID();
    await db.batch([
      db
        .prepare(
          "INSERT INTO tournament_entries(id,tournament_key,account_id,entered_at_ms) VALUES(?,?,?,0)",
        )
        .bind(entry, key, account.id),
      db
        .prepare(
          "INSERT INTO tournament_scores(entry_id,tournament_key,games,final_rank) VALUES(?,?,1,1)",
        )
        .bind(entry, key),
    ]);
  }
  await markGoogleSession(active.token, db);
  const settings = { ...env, ADMIN_ACCOUNT_IDS: JSON.stringify([active.id]) };
  for (const frames of [false, true]) {
    const headers = frames ? avatarFramesHeaders : {};
    const list = await webRequest("/api/tournaments?game=all", { headers }).response;
    const { tournaments } = await list.json<{
      tournaments: { id: number; winners: unknown[] }[];
    }>();
    const winners = tournaments.find(({ id }) => id === tournamentId)!.winners;
    expect(winners).toHaveLength(2);
    expect(winners).toContainEqual({
      name: "登録名",
      avatarUrl: expect.any(String),
      ...(frames ? { avatarFrame: "gold" } : {}),
    });
    expect(winners).toContainEqual({ name: "登録名", avatarUrl: expect.any(String) });

    const admin = await webRequest(
      "/api/admin/users?status=linked",
      { headers: { ...headers, Cookie: active.cookie } },
      settings,
    ).response;
    expect(admin.status).toBe(200);
    const { users } = await admin.json<{ users: { username: string; avatarFrame?: string }[] }>();
    expect(users.find((user) => user.username === active.username)?.avatarFrame).toBe(
      frames ? "gold" : undefined,
    );
  }
});

test("保存待ちの確認中に D1 へ公開された直前局は、同じ部屋世代と対局の組で再確認する", async () => {
  const account = await supporter();
  const record = humanFixtureRecord(account.id, 2);
  let calls = 0;
  const rooms = {
    getByName: () => ({
      async readAvatarFrameSubjects() {
        calls++;
        await writeMatch(db, record);
        return null;
      },
    }),
  } as unknown as Env["GAME_ROOM"];
  const target = {
    source: "result",
    roomId: record.roomId,
    instanceId: record.instanceId,
    matchId: record.id,
    playerId: record.participants[0]!.id,
  } as const;
  const settings = { ...env, GAME_ROOM: rooms };
  const crossing = await batchFrames([target], settings);
  expect(await crossing.json()).toEqual([{ avatarFrame: "gold" }]);
  expect(calls).toBe(1);
  const archived = await batchFrames(
    [target, { ...target, instanceId: crypto.randomUUID() }],
    settings,
  );
  expect(await archived.json()).toEqual([{ avatarFrame: "gold" }, {}]);
  expect(calls).toBe(1);
});

test("同じ名前と画像の同率優勝者は公開ID編集で並び替わり、枠付き応答だけが違いを表す", async () => {
  const active = await supporter();
  const plain = await registered();
  const key = crypto.randomUUID();
  const tournamentId = 104;
  const preset = avatarPresets[0]!.id;
  await db
    .prepare(`INSERT INTO tournaments
    (key,public_id,name,starts_at_ms,ends_at_ms,published,finalized_at_ms,created_at_ms,updated_at_ms)
    VALUES (?,?,'同率優勝',1000,2000,1,3000,0,0)`)
    .bind(key, tournamentId)
    .run();
  for (const [account, username, id] of [
    [active, "a_tied_winner", "00000000-0000-4000-8000-000000000100"],
    [plain, "b_tied_winner", "00000000-0000-4000-8000-000000000101"],
  ] as const) {
    await db.batch([
      db
        .prepare("UPDATE user SET username=?,avatarPresetId=? WHERE id=?")
        .bind(username, preset, account.id),
      db
        .prepare(
          "INSERT INTO tournament_entries(id,tournament_key,account_id,entered_at_ms) VALUES(?,?,?,0)",
        )
        .bind(id, key, account.id),
      db
        .prepare(
          "INSERT INTO tournament_scores(entry_id,tournament_key,games,final_rank) VALUES(?,?,1,1)",
        )
        .bind(id, key),
    ]);
  }
  const soloKey = crypto.randomUUID();
  const soloEntry = crypto.randomUUID();
  await db.batch([
    db
      .prepare(`INSERT INTO tournaments
      (key,public_id,name,starts_at_ms,ends_at_ms,published,finalized_at_ms,created_at_ms,updated_at_ms)
      VALUES (?,105,'単独優勝',1000,2000,1,3000,0,0)`)
      .bind(soloKey),
    db
      .prepare(
        "INSERT INTO tournament_entries(id,tournament_key,account_id,entered_at_ms) VALUES(?,?,?,0)",
      )
      .bind(soloEntry, soloKey, active.id),
    db
      .prepare(
        "INSERT INTO tournament_scores(entry_id,tournament_key,games,final_rank) VALUES(?,?,1,1)",
      )
      .bind(soloEntry, soloKey),
  ]);
  async function readWinners(frameScope?: string, id = tournamentId) {
    const response = await webRequest("/api/tournaments", {
      headers: frameScope ? { [avatarFramesHeader]: frameScope } : {},
    }).response;
    expect(response.status).toBe(200);
    const { tournaments } = await response.json<{
      tournaments: { id: number; winners: unknown[] }[];
    }>();
    return tournaments.find((tournament) => tournament.id === id)!.winners;
  }
  const before = await readWinners();
  const framed = await readWinners("1");
  expect(before).toEqual(Array(2).fill({ name: "登録名", avatarUrl: expect.any(String) }));
  expect(framed).toEqual([{ ...(before[0] as object), avatarFrame: "gold" }, before[1]]);
  await db.prepare("UPDATE user SET username='z_tied_winner' WHERE id=?").bind(active.id).run();
  expect(await readWinners()).toEqual(before);
  expect(await readWinners("1")).toEqual([framed[1], framed[0]]);
  expect(await readWinners(tiedWinnerAvatarFrames)).toEqual([framed[1], framed[0]]);
  expect(await readWinners(tiedWinnerAvatarFrames, 105)).toEqual([before[0]]);
  expect(await readWinners("1", 105)).toEqual([framed[0]]);
});
