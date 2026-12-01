import { expect, test } from "bun:test";
import {
  chatTextSchema,
  roomNameInputSchema,
  roomNameSchema,
  roomSchema,
  roomTimeControl,
  storedRoomNameSchema,
} from "../src";

test("ルーム名は前後の空白を除き、見た目で20文字まで受け付ける", () => {
  const name = "👨‍👩‍👧‍👦".repeat(20);
  for (const schema of [roomNameSchema, roomNameInputSchema]) {
    expect(schema.parse(`　${name}\t `)).toBe(name);
    expect(schema.safeParse(`${name}あ`).success).toBe(false);
  }
});

test("ルーム名は前後や途中にある改行とURLを拒否する", () => {
  for (const schema of [roomNameSchema, roomNameInputSchema]) {
    for (const newline of ["\n", "\r", "\u2028", "\u2029"]) {
      expect(schema.safeParse(`名前${newline}`).success).toBe(false);
      expect(schema.safeParse(`名${newline}前`).success).toBe(false);
    }
    for (const url of ["https://例", "www.例", "example.com"])
      expect(schema.safeParse(`案内 ${url}`).success).toBe(false);
  }
});

test("長い絵文字20個を許可し、結合文字でUTF-16の上限を超える名前を拒否する", () => {
  for (const schema of [roomNameSchema, roomNameInputSchema]) {
    for (const emoji of ["👩‍👩‍👧‍👦", "🧑🏽‍🤝‍🧑🏿"]) {
      const name = emoji.repeat(20);
      expect(schema.parse(name)).toBe(name);
    }
    const oversized = schema.safeParse(`a${"\u0301".repeat(256)}`);
    expect(oversized.error?.issues.map((issue) => issue.message)).toEqual([
      "ルーム名が長すぎます。",
    ]);
  }
});

test("空欄はルーム名の値として拒否し、入力欄ではnullに変換する", () => {
  for (const blank of ["", "　\t "]) {
    expect(roomNameSchema.safeParse(blank).success).toBe(false);
    expect(roomNameInputSchema.parse(blank)).toBeNull();
  }
});

test("保存済みのルーム名は現在の入力規則を適用せず、元の文字列を読み取る", () => {
  const waiting = {
    id: "12345",
    instanceId: "00000000-0000-4000-8000-000000000001",
    status: "waiting",
    settings: { game: "reversi", timeControl: roomTimeControl },
    publicUpdatedAtMs: 1000,
    lastActivityAtMs: 1000,
    players: [],
    eliminations: [],
    game: null,
    clock: null,
    lastRound: null,
    roundId: null,
    positionRevision: 0,
  };
  for (const roomName of ["https://example.com", "あ".repeat(21), " 前\n後 "]) {
    expect(roomSchema.parse({ ...waiting, roomName }).roomName).toBe(roomName);
    expect(roomNameSchema.safeParse(roomName).success).toBe(false);
    expect(roomNameInputSchema.safeParse(roomName).success).toBe(false);
  }
  for (const roomName of ["", "あ".repeat(257)]) {
    expect(storedRoomNameSchema.safeParse(roomName).success).toBe(false);
    expect(roomSchema.safeParse({ ...waiting, roomName }).success).toBe(false);
  }
});

test("チャット本文は引き続き改行を許可し、URLを拒否する", () => {
  expect(chatTextSchema.parse(" こんにちは\n対戦しましょう ")).toBe("こんにちは\n対戦しましょう");
  for (const url of ["https://例", "www.例", "example.com"])
    expect(chatTextSchema.safeParse(`案内\n${url}`).success).toBe(false);
});
