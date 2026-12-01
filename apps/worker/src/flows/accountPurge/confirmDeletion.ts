import type { AuthEnv } from "../../adapters/account/auth";
import { checkDeletionCredentials } from "../../adapters/privacy/deletionCredentials";
import { D1DeletionConfirmation } from "../../adapters/privacy/deletionConfirmation";
import {
  hasVerifiedDeletion,
  type DeletionVerification,
} from "../../adapters/privacy/deletionVerification";
import { requestDeletion } from "./requestDeletion";

export async function confirmAccountDeletion(
  env: AuthEnv,
  proof: DeletionVerification,
  receipt: string,
) {
  if (!(await hasVerifiedDeletion(env.APP_DB, proof, Date.now())))
    return { status: "unverified" } as const;
  const { credentials, strict, invalidOriginal, additional } = await checkDeletionCredentials(
    env,
    proof,
  );
  if (invalidOriginal) return { status: "unverified" } as const;
  if (additional)
    return { status: "additional_reauth_required", provider: additional.provider } as const;
  if (await requestDeletion(env, proof.accountId, receipt, { proof, credentials, strict }))
    return { status: "accepted" } as const;

  const seated = await new D1DeletionConfirmation(env.APP_DB).isSeated(proof.accountId);
  return { status: seated ? "rejected" : "credentials_changed" } as const;
}
