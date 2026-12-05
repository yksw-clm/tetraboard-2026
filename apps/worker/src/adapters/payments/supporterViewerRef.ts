import type { AuthEnv } from "../account/auth";
import { accountSessionRef } from "../account/authTokens";

export function supporterViewerRef(env: AuthEnv, accountId: string, sessionId: string) {
  return accountSessionRef(env, "supporter-viewer", accountId, sessionId);
}
