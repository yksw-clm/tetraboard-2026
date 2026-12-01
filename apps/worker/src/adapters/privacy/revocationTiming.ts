import { oauthDatabaseNow } from "../account/providerAuthorizationClock";
import { providerHTTPTimeoutMs } from "../account/providerAccessIdentity";

const revocationSafetyMarginMs = 5_000;
export const revocationRequestTimeoutMs = providerHTTPTimeoutMs;

// 2社の解除は直列で試すため、通信2回分にD1などの待ち時間を加えます。
export const minimumRevocationLifetimeMs =
  2 * revocationRequestTimeoutMs + revocationSafetyMarginMs;

// 1社の通信と台帳の更新を同じ占有期間に収めます。
export const revocationClaimLifetimeMs = 3 * revocationRequestTimeoutMs;

export const minimumRevocationClaimToSendMs = revocationRequestTimeoutMs + revocationSafetyMarginMs;

export const revocationDatabaseNow = `MAX(?5,${oauthDatabaseNow})`;
