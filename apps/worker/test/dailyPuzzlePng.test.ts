import { expect, test } from "vitest";
import { crc32, decodePng, encodePng } from "../src/dailyPuzzleOgp/png";

test("PNG の RGB 画素を往復し CRC32 の既知値を返す", async () => {
  expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  const image = {
    width: 2,
    height: 2,
    pixels: new Uint8Array([255, 0, 2, 255, 4, 5, 6, 255, 7, 8, 9, 255, 10, 11, 12, 255]),
  };
  expect(await decodePng(await encodePng(image))).toEqual(image);
});
