import { expect, test } from "bun:test";
import { createTemporaryUsername, keptSetupUsername } from "../src";

const valid = (username: string) => /^[a-z0-9_]{3,20}$/.test(username);

test("仮の ID は tetra_ と 0 で埋めた数字 6 桁", () => {
  expect(createTemporaryUsername(() => 7)).toBe("tetra_000007");
  expect(createTemporaryUsername((max) => max - 1)).toBe("tetra_999999");
});

test("ID を省いたときに今の ID を使うかは、付け替えの設定と ID の決まりで決まる", () => {
  const keep = { replaceGuestUsername: false, isValidUsername: valid };
  const replace = { replaceGuestUsername: true, isValidUsername: valid };
  expect(keptSetupUsername(null, keep)).toBeNull();
  expect(keptSetupUsername("Bad-ID", keep)).toBeNull();
  expect(keptSetupUsername("guest_0123456789abcd", keep)).toBe("guest_0123456789abcd");
  expect(keptSetupUsername("guest_0123456789abcd", replace)).toBeNull();
  expect(keptSetupUsername("old_player", replace)).toBe("old_player");
});
