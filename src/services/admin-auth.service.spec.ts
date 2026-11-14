import { HttpException } from "@nestjs/common";
import { hash } from "bcrypt";

import { AdminAuthService } from "./admin-auth.service";
import { generateTotpSecret, totpCode, encryptSecret } from "@utils/auth";

/** Redis in memory: values are JSON like the real wrapper. */
const memoryRedis = () => {
  const store = new Map<string, string>();
  return {
    store,
    get: async (k: string) => (store.has(k) ? JSON.parse(store.get(k)) : null),
    set: async (k: string, v: unknown) => void store.set(k, JSON.stringify(v)),
    delete: async (k: string) => void store.delete(k),
    incr: async (k: string) => {
      const n = Number(store.get(k) ?? 0) + 1;
      store.set(k, String(n));
      return n;
    },
    ttl: async () => 900,
    expire: async () => undefined,
  };
};

const req = (cookies: Record<string, string> = {}) =>
  ({ ip: "1.2.3.4", headers: { "user-agent": "jest" }, cookies }) as any;
const res = () => ({ cookie: jest.fn(), clearCookie: jest.fn() }) as any;

const build = async (user: any) => {
  const redis = memoryRedis();
  const qb: any = {
    addSelect: () => qb,
    leftJoinAndSelect: () => qb,
    where: () => qb,
    getOne: async () => user,
  };
  const users: any = {
    createQueryBuilder: () => qb,
    findOne: async () => user,
    update: jest.fn(),
  };
  const backup: any = {
    findOne: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    insert: jest.fn(),
  };
  const audit: any = { insert: jest.fn() };
  const service = new AdminAuthService(users, backup, audit, redis as any);
  return { service, redis, audit, users, backup };
};

const adminUser = async (extra: any = {}) => ({
  id: 7,
  username: "boss",
  password: await hash("secret-pass", 4),
  type: { level: 10 },
  totpEnabled: false,
  ...extra,
});

describe("AdminAuthService", () => {
  it("asks a new admin to set up 2FA, and an enrolled one for a code", async () => {
    const fresh = await build(await adminUser());
    expect((await fresh.service.login(req(), res(), "boss", "secret-pass")).mfa).toBe("setup");

    const secret = generateTotpSecret();
    const enrolled = await build(
      await adminUser({ totpEnabled: true, totpSecret: encryptSecret(secret) }),
    );
    expect((await enrolled.service.login(req(), res(), "boss", "secret-pass")).mfa).toBe("required");
  });

  it("answers a wrong password and an unknown login the same way", async () => {
    const known = await build(await adminUser());
    const unknown = await build(null);
    const a = await known.service.login(req(), res(), "boss", "nope").catch((e) => e);
    const b = await unknown.service.login(req(), res(), "ghost", "nope").catch((e) => e);
    expect(a.getStatus()).toBe(401);
    expect(b.getStatus()).toBe(401);
    expect(a.getResponse().code).toBe(b.getResponse().code);
  });

  it("blocks the 6th attempt for 15 minutes and writes every failure to the audit log", async () => {
    const { service, audit } = await build(await adminUser());
    for (let i = 0; i < 5; i++) {
      await service.login(req(), res(), "boss", "bad").catch(() => undefined);
    }
    const err = await service.login(req(), res(), "boss", "secret-pass").catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(429);
    expect(err.getResponse().retryAfter).toBe(900);
    expect(audit.insert).toHaveBeenCalledTimes(5);
  });

  it("tells a level-1 user they have no access, with the level", async () => {
    const { service } = await build(await adminUser({ type: { level: 1 } }));
    const err = await service.login(req(), res(), "boss", "secret-pass").catch((e) => e);
    expect(err.getStatus()).toBe(403);
    expect(err.getResponse()).toMatchObject({ code: "NO_ACCESS", level: 1 });
  });

  it("opens a session only with a valid code, and the game cookie is not enough", async () => {
    const secret = generateTotpSecret();
    const { service } = await build(
      await adminUser({ totpEnabled: true, totpSecret: encryptSecret(secret) }),
    );
    const { ticket } = (await service.login(req(), res(), "boss", "secret-pass")) as any;

    const bad = await service.totp(req(), res(), { ticket, code: "000000" }).catch((e) => e);
    expect(bad.getResponse().code).toBe("INVALID_CODE");

    const r = res();
    await service.totp(req(), r, { ticket, code: totpCode(secret) });
    expect(r.cookie).toHaveBeenCalledWith("admin_session", expect.any(String), expect.objectContaining({ httpOnly: true, sameSite: "strict" }));

    const sid = r.cookie.mock.calls[0][1];
    expect(await service.resolve(req({ admin_session: sid }))).toEqual({ sub: { id: 7, level: 10 } });
    expect(await service.resolve(req({ access_token: "game-jwt" }))).toBeNull();
  });

  it("skips the code on a trusted device, but only for the same user", async () => {
    const secret = generateTotpSecret();
    const { service, redis } = await build(
      await adminUser({ totpEnabled: true, totpSecret: encryptSecret(secret) }),
    );
    const first = await service.login(req(), res(), "boss", "secret-pass");
    const r = res();
    await service.totp(req(), r, { ticket: (first as any).ticket, code: totpCode(secret), trust: true });
    const trust = r.cookie.mock.calls.find((c: any[]) => c[0] === "admin_trust")[1];

    const again = await service.login(req({ admin_trust: trust }), res(), "boss", "secret-pass");
    expect(again.mfa).toBe("trusted");

    await redis.set(`admin:trust:${trust}`, 999);
    const other = await service.login(req({ admin_trust: trust }), res(), "boss", "secret-pass");
    expect(other.mfa).toBe("required");
  });

  it("ends the session after 12 hours even if it is active", async () => {
    const { service, redis } = await build(await adminUser());
    await redis.set("admin:sess:abc", { userId: 7, createdAt: Date.now() - 13 * 3600 * 1000 });
    expect(await service.resolve(req({ admin_session: "abc" }))).toBeNull();
    expect(redis.store.has("admin:sess:abc")).toBe(false);
  });

  it("shows the 8 backup codes once after setup and the ticket cannot be reused", async () => {
    const { service, backup } = await build(await adminUser());
    const { ticket } = (await service.login(req(), res(), "boss", "secret-pass")) as any;
    const { secret } = await service.setupStart(ticket);
    const out = await service.setupConfirm(req(), res(), ticket, totpCode(secret));
    expect(out.backupCodes).toHaveLength(8);
    expect(backup.insert).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ userId: 7 })]));
    await expect(service.setupConfirm(req(), res(), ticket, totpCode(secret))).rejects.toMatchObject({ status: 401 });
  });
});
