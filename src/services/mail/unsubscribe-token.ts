import { createHmac, timingSafeEqual } from "crypto";

const secret = () => process.env.UNSUBSCRIBE_SECRET || process.env.PRIVATE_KEY || "";

const sign = (userId: number) => createHmac("sha256", secret()).update(`unsub:${userId}`).digest("base64url");

/** `<userId>.<hmac>`: only we can make it, so the link cannot be used to unsubscribe somebody else. */
export function makeUnsubscribeToken(userId: number): string {
  if (!secret()) throw new Error("UNSUBSCRIBE_SECRET or PRIVATE_KEY is required to sign unsubscribe links");
  return `${userId}.${sign(userId)}`;
}

/** The user id, or `null` for anything that is not our signature. */
export function readUnsubscribeToken(token: string): number | null {
  const [id, sig] = String(token ?? "").split(".");
  if (!/^\d{1,12}$/.test(id ?? "") || !sig || !secret()) return null;
  const expected = Buffer.from(sign(Number(id)));
  const given = Buffer.from(sig);
  return given.length === expected.length && timingSafeEqual(given, expected) ? Number(id) : null;
}
