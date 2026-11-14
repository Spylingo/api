import { createHmac, timingSafeEqual } from "crypto";

/**
 * Verifies a Svix-signed webhook (what Resend uses) without the `svix` package:
 * HMAC-SHA256 over `${id}.${timestamp}.${rawBody}` with the base64 key after `whsec_`.
 * The header may carry several space-separated `v1,<signature>` entries (key rotation).
 */
export function verifySvix(
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
  secret: string,
  now = Date.now(),
  toleranceS = 300,
): boolean {
  const get = (name: string): string => {
    const v = headers[name];
    return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
  };
  const id = get("svix-id");
  const timestamp = get("svix-timestamp");
  const signatures = get("svix-signature");
  if (!secret || !id || !timestamp || !signatures) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > toleranceS) return false;

  const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${rawBody}`).digest();

  return signatures.split(" ").some((entry) => {
    const [version, sig] = entry.split(",");
    if (version !== "v1" || !sig) return false;
    const given = Buffer.from(sig, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** Test helper and the reverse of `verifySvix`: signs a body the way Resend does. */
export function signSvix(rawBody: string, id: string, timestamp: number, secret: string): string {
  const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
  return `v1,${createHmac("sha256", key).update(`${id}.${timestamp}.${rawBody}`).digest("base64")}`;
}
