export function createPaymentCorrelator(secret: string) {
  const encoder = new TextEncoder();
  const key = crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return async (accountId: string) => {
    const hash = await crypto.subtle.sign("HMAC", await key, encoder.encode(accountId));
    const base64 = btoa(String.fromCharCode(...new Uint8Array(hash)));
    return `v1_${base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")}`;
  };
}
