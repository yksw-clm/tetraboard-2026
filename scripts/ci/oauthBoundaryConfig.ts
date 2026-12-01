import { databaseIdPattern } from "../../apps/worker/src/adapters/account/oauthWriteBoundary";
import { object, type Environment } from "./oauthBoundaryRecovery";

export function deploymentEnvironment(value: unknown): Environment {
  if (value !== "development" && value !== "production") throw new Error("Invalid environment");
  return value;
}

export async function configuredDatabase(environment: Environment) {
  const config = object(
    await Bun.file(new URL("../../apps/worker/wrangler.jsonc", import.meta.url)).json(),
  );
  const stages = object(config.env);
  const stage = object(stages[environment]);
  const other = object(stages[environment === "development" ? "production" : "development"]);
  const read = (entry: Record<string, unknown>) => {
    if (!Array.isArray(entry.d1_databases)) throw new Error("Missing bindings");
    const matches = entry.d1_databases.filter((binding) => binding?.binding === "APP_DB");
    const id: unknown = matches[0]?.database_id;
    if (
      matches.length !== 1 ||
      typeof id !== "string" ||
      !databaseIdPattern.test(id) ||
      id.startsWith("00000000-") ||
      object(entry.vars).OAUTH_WRITE_DB_ID !== id
    )
      throw new Error("Invalid D1 binding");
    return id;
  };
  const id = read(stage);
  if (id === read(other)) throw new Error("Environments share a database");
  return id;
}
