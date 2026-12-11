import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

// adapter が出したデプロイの設定が、指定した環境の Worker と Service Binding を指しているかを確かめます。
// 開発環境へのデプロイで本番の設定を出さないための確認です。
const expected = {
  development: { name: "tetraboard-web-dev", api: "tetraboard-dev" },
  production: { name: "tetraboard-web", api: "tetraboard-2026" },
} as const;

const environment = process.argv[2];
if (environment !== "development" && environment !== "production")
  throw new Error("Usage: bun scripts/verifyDeployConfig.ts <development|production>");

const root = resolve(import.meta.dirname, "..");
const redirect = resolve(root, ".wrangler/deploy/config.json");
const { configPath } = JSON.parse(await readFile(redirect, "utf8")) as { configPath: string };
const config = JSON.parse(await readFile(resolve(dirname(redirect), configPath), "utf8")) as {
  name?: string;
  services?: { binding: string; service: string }[];
};
const api = config.services?.find((service) => service.binding === "API")?.service;
const want = expected[environment];
if (config.name !== want.name || api !== want.api)
  throw new Error(
    `デプロイの設定が ${environment} と一致しません: name=${config.name} API=${api}（期待: ${want.name} / ${want.api}）`,
  );
console.info(`Deploy config: ${config.name} (API → ${api})`);
