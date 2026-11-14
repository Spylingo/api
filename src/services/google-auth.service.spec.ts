import { createSign, generateKeyPairSync } from "crypto";
import { GoogleAuthService } from "./google-auth.service";

const b64 = (o: object | Buffer): string =>
  (Buffer.isBuffer(o) ? o : Buffer.from(JSON.stringify(o))).toString("base64url");
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...(publicKey.export({ format: "jwk" }) as object), kid: "k1", alg: "RS256", use: "sig" };

function token(claims: Record<string, unknown>, opts: { key?: typeof privateKey; kid?: string } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "RS256", kid: opts.kid ?? "k1", typ: "JWT" });
  const body = b64({
    iss: "https://accounts.google.com",
    aud: "client-1",
    sub: "g-123",
    email: "Foo@Gmail.com",
    email_verified: true,
    name: "Foo Bar",
    iat: now,
    exp: now + 600,
    ...claims,
  });
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(opts.key ?? privateKey);
  return `${head}.${body}.${b64(sig)}`;
}

describe("GoogleAuthService.verifyIdToken", () => {
  process.env.GOOGLE_CLIENT_ID = "client-1";
  const svc = new GoogleAuthService(async () => [jwk as any]);

  it("accepts a good token and lower-cases the email", async () => {
    expect(await svc.verifyIdToken(token({}))).toEqual({ sub: "g-123", email: "foo@gmail.com", name: "Foo Bar" });
  });

  it("accepts the bare issuer too", async () => {
    expect((await svc.verifyIdToken(token({ iss: "accounts.google.com" }))).sub).toBe("g-123");
  });

  it.each([
    ["a wrong audience", { aud: "someone-else" }],
    ["a wrong issuer", { iss: "https://evil.example" }],
    ["an expired token", { exp: Math.floor(Date.now() / 1000) - 10 }],
    ["an unverified email", { email_verified: false }],
    ["no email", { email: undefined }],
    ["no subject", { sub: undefined }],
  ])("rejects %s", async (_n, claims) => {
    await expect(svc.verifyIdToken(token(claims as any))).rejects.toThrow();
  });

  it("rejects a forged signature and an unknown key id", async () => {
    await expect(svc.verifyIdToken(token({}, { key: other.privateKey }))).rejects.toThrow();
    await expect(svc.verifyIdToken(token({}, { kid: "nope" }))).rejects.toThrow();
  });

  it("rejects garbage and the alg none trick", async () => {
    await expect(svc.verifyIdToken("abc")).rejects.toThrow();
    const none = `${b64({ alg: "none", kid: "k1" })}.${b64({ aud: "client-1", iss: "accounts.google.com", sub: "x", email: "a@b.co", email_verified: true, exp: 9999999999 })}.`;
    await expect(svc.verifyIdToken(none)).rejects.toThrow();
  });

  it("is off without GOOGLE_CLIENT_ID", async () => {
    const id = process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_ID;
    await expect(svc.verifyIdToken(token({}))).rejects.toThrow(/not configured/i);
    process.env.GOOGLE_CLIENT_ID = id;
  });
});
