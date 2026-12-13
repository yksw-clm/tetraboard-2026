import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { routeGroups } from "../src/lib/routeGroups.ts";

const routesDir = join(import.meta.dirname, "../src/routes");
const routeFile = /^\+(page|server)(\.server)?\.(svelte|ts|js)$/;

/** src/routes の中で、ページか +server を持つディレクトリをルート ID にする。 */
function routeIdsOnDisk(): string[] {
  const ids = new Set<string>();
  for (const entry of readdirSync(routesDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !routeFile.test(entry.name)) continue;
    const dir = relative(routesDir, entry.parentPath).split(sep).join("/");
    ids.add(dir ? `/${dir}` : "/");
  }
  return [...ids].sort();
}

test("すべてのルートが、本番へ出すまとまりの表に 1 回だけある", () => {
  // ページを足して src/lib/routeGroups.ts に書き忘れると、ここで落ちる。
  expect(Object.keys(routeGroups).sort()).toEqual(routeIdsOnDisk());
});
