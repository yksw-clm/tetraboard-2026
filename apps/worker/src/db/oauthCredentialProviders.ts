// DB の資格に使うプロバイダーです。認可の開始を受け付ける方法は別に定義します。
export const oauthCredentialProviders = ["google", "discord", "twitter"] as const;
export const oauthCredentialProvidersSql = oauthCredentialProviders
  .map((provider) => `'${provider}'`)
  .join(",");
