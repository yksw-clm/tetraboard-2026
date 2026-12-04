import { describe, expect, test } from "bun:test";
import {
  parseRegistrationReturn,
  registrationPath,
} from "../src/features/account/registrationReturn";

const now = 1_790_899_200_000;
const value = {
  path: "/games/four-shogi",
  createdAt: now,
  oauthStarted: true,
  entry: {
    intent: "create",
    name: "入力中",
    roomCode: "12",
    mode: "doubles",
    threePlayerAttackProhibited: false,
    cpuLevel: 2,
  },
};
describe("登録後の復帰情報", () => {
  test("サポーターの申込みには完全一致のパスだけを許可する", () => {
    expect(registrationPath("/supporter")).toBe("/supporter");
    expect(
      parseRegistrationReturn({ ...value, path: "/supporter", entry: undefined }, now)?.path,
    ).toBe("/supporter");
    for (const path of ["/supporter?offer=1", "/supporter#terms", "/supporter/x", "/supporter/"])
      expect(registrationPath(path)).toBeNull();
  });
  test.each(["shogi", "reversi", "four-shogi", "four-reversi"])(
    "レート戦への復帰は固定のダイアログURLだけを許可する %s",
    (game) => {
      const path = `/games/${game}?matchmaking=1`;
      expect(registrationPath(path)).toBe(path);
      expect(parseRegistrationReturn({ ...value, path, entry: undefined }, now)?.path).toBe(path);
      for (const invalid of [
        `${path}&next=https://example.com`,
        `${path}&matchmaking=1`,
        `${path}#other`,
        `/games/${game}?matchmaking=0`,
        `/games/${game}?matchmaking=%31`,
      ])
        expect(registrationPath(invalid)).toBeNull();
    },
  );
  test("レート非対応ゲームのダイアログを復帰先にしない", () => {
    for (const game of ["gomoku", "four-gomoku"])
      expect(registrationPath(`/games/${game}?matchmaking=1`)).toBeNull();
  });
  test("入力途中の参加情報を保持し、アカウントや参加資格は復元対象に含めない", () => {
    expect(parseRegistrationReturn({ ...value, token: "secret", account: "another" }, now)).toEqual(
      value,
    );
  });
  test("両ロビーと部屋世代付きの部屋URLだけに戻れる", () => {
    expect(registrationPath("/games/four-reversi")).toBe("/games/four-reversi");
    const path = "/rooms/12345?invite=00000000-0000-4000-8000-000000000010";
    expect(registrationPath(path)).toBe(path);
    for (const target of [
      "https://example.com",
      "//example.com",
      "/rooms/12345",
      `${path}&invite=other`,
      `${path}#x`,
      "/login",
      "/admin",
      "/account",
      "/games/four-shogi?next=https://example.com",
      "/rooms/12345?invite=invalid",
    ])
      expect(registrationPath(target)).toBeNull();
  });
  test("大会の復帰先と参加意図は同じ正の大会番号だけを受け入れる", () => {
    expect(registrationPath("/tournaments/1")).toBe("/tournaments/1");
    expect(
      parseRegistrationReturn(
        { path: "/tournaments/1", tournamentEntry: 1, createdAt: now, oauthStarted: true },
        now,
      )?.tournamentEntry,
    ).toBe(1);
    for (const path of [
      "/tournaments/0",
      "/tournaments/01",
      "/tournaments/-1",
      "/tournaments/1?entry=1",
      "/tournaments/9007199254740992",
    ])
      expect(registrationPath(path)).toBeNull();
    for (const tournamentEntry of [0, -1, 2, "1", null])
      expect(
        parseRegistrationReturn(
          { path: "/tournaments/1", tournamentEntry, createdAt: now, oauthStarted: true },
          now,
        ),
      ).toBeNull();
    expect(
      parseRegistrationReturn({ path: "/tournaments/1", createdAt: now, oauthStarted: true }, now)
        ?.tournamentEntry,
    ).toBeUndefined();
  });
  test("未来・期限切れ・破損した情報を適用しない", () => {
    expect(parseRegistrationReturn(value, now + 3_599_999)).not.toBeNull();
    for (const record of [
      null,
      [],
      { ...value, createdAt: now + 1 },
      { ...value, createdAt: now - 3_600_000 },
      { ...value, createdAt: NaN },
      { ...value, oauthStarted: "true" },
      { ...value, entry: { ...value.entry, mode: "other" } },
      { ...value, entry: { ...value.entry, selectedRoomId: 12345 } },
      ...[0, 3, "2", null].map((cpuLevel) => ({ ...value, entry: { ...value.entry, cpuLevel } })),
    ])
      expect(parseRegistrationReturn(record, now)).toBeNull();
  });
  test("部屋の入力とロビーの入力を取り違えない", () => {
    expect(parseRegistrationReturn({ ...value, joinName: "別の入力" }, now)).toBeNull();
    expect(
      parseRegistrationReturn(
        { ...value, path: "/rooms/12345?invite=00000000-0000-4000-8000-000000000010" },
        now,
      ),
    ).toBeNull();
  });
  test("掲示板の下書きは許可済みの投稿先と掲示板の文字数で検証する", () => {
    const path = "/games/four-shogi/posts";
    const match = "00000000-0000-4000-8000-000000000010";
    const attachedPath = `${path}?match=${match}&position=9`;
    const text = ` ${"👨‍👩‍👧‍👦".repeat(1000)}\n`;
    const draft = {
      path: attachedPath,
      createdAt: now,
      oauthStarted: true,
      boardDraft: { kind: "post", text },
    };
    expect(parseRegistrationReturn(draft, now)).toEqual(draft);
    for (const invalid of [
      { ...draft, path: "/games/four-shogi" },
      { ...draft, path: `/posts/${match}` },
      { ...draft, path: `${attachedPath}&position=1` },
      { ...draft, path: `${path}?match=bad&position=9` },
      { ...draft, path: `${path}?match=${match}&position=9007199254740992` },
      { ...draft, boardDraft: { kind: "post", text: "あ".repeat(1001) } },
      { ...draft, boardDraft: { kind: "post", text: " \n" } },
    ])
      expect(parseRegistrationReturn(invalid, now)).toBeNull();
  });

  test("横断掲示板へは投稿先と添付を本文とともに復元し、返信やURLの添付指定を拒否する", () => {
    const boardDraft = {
      kind: "post",
      text: "開始局面の下書き",
      game: "gomoku",
      attachment: { matchId: "00000000-0000-4000-8000-000000000010", position: 0 },
    };
    const draft = { path: "/posts", boardDraft, createdAt: now, oauthStarted: true };
    expect(parseRegistrationReturn(draft, now)).toEqual(draft);
    expect(parseRegistrationReturn({ ...draft, path: "/posts/" }, now)?.boardDraft).toEqual(
      boardDraft,
    );
    for (const invalid of [
      { ...draft, path: `/posts?match=${boardDraft.attachment.matchId}&position=0` },
      { ...draft, path: "/posts/123" },
      { ...draft, boardDraft: { ...boardDraft, kind: "reply" } },
      { ...draft, boardDraft: { ...boardDraft, game: undefined } },
      { ...draft, boardDraft: { ...boardDraft, game: "unknown" } },
      {
        ...draft,
        boardDraft: { ...boardDraft, attachment: { ...boardDraft.attachment, position: -1 } },
      },
      {
        ...draft,
        boardDraft: { ...boardDraft, attachment: { ...boardDraft.attachment, matchId: "bad" } },
      },
    ])
      expect(parseRegistrationReturn(invalid, now)).toBeNull();
  });
});
