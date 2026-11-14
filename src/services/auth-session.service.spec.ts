import { JwtService } from "@nestjs/jwt";
import { AuthSessionService } from "./auth-session.service";

describe("AuthSessionService.destroyOthers", () => {
  process.env.PRIVATE_KEY = "test-private";
  const jwt = new JwtService({});
  const refresh = (id: number) => jwt.sign({ sub: id }, { secret: "test-private", expiresIn: 600 });

  function setup(store: Record<string, unknown>) {
    const redis = {
      scanKeys: async () => Object.keys(store),
      get: async (k: string) => store[k] ?? null,
      delete: async (k: string) => {
        delete store[k];
      },
    };
    return new AuthSessionService(jwt, {} as any, redis as any);
  }

  it("removes the other sessions of the user and keeps the current one and other users", async () => {
    const store: Record<string, unknown> = {
      "sess:a": { refreshToken: refresh(1) },
      "sess:b": { refreshToken: refresh(1) },
      "sess:c": { refreshToken: refresh(2) },
      "sess:d": {},
      "sess:e": { refreshToken: "garbage" },
    };
    const n = await setup(store).destroyOthers(1, "a");
    expect(n).toBe(1);
    expect(Object.keys(store).sort()).toEqual(["sess:a", "sess:c", "sess:d", "sess:e"]);
  });

  it("without a kept session removes them all", async () => {
    const store: Record<string, unknown> = {
      "sess:a": { refreshToken: refresh(1) },
      "sess:b": { refreshToken: refresh(1) },
    };
    expect(await setup(store).destroyOthers(1)).toBe(2);
    expect(Object.keys(store)).toEqual([]);
  });
});

describe("AuthSessionService.resolve gate", () => {
  process.env.PRIVATE_KEY = "test-private";
  process.env.PUBLIC_KEY = "test-public";
  const jwt = new JwtService({});

  function run(user: any) {
    const svc = new AuthSessionService(jwt, { findOne: async () => user } as any, {} as any);
    const res: any = { cookie: jest.fn(), clearCookie: jest.fn() };
    const req: any = {
      cookies: {},
      session: {
        refreshToken: jwt.sign({ sub: 1 }, { secret: "test-private", expiresIn: 600 }),
        destroy: (cb: () => void) => cb(),
      },
    };
    return svc.resolve(req, res).then((auth) => ({ auth, res }));
  }

  it("refreshes the access token of a confirmed account", async () => {
    const { auth } = await run({ id: 1, type: { type: "user", level: 1 }, emailVerifiedAt: new Date() });
    expect(auth?.sub.id).toBe(1);
  });

  it("lets a guest through", async () => {
    const { auth } = await run({ id: 1, type: { type: "guest", level: 0 }, emailVerifiedAt: null });
    expect(auth?.sub.id).toBe(1);
  });

  it("drops the session of an account without a confirmed mailbox", async () => {
    const { auth, res } = await run({ id: 1, type: { type: "user", level: 1 }, emailVerifiedAt: null });
    expect(auth).toBeNull();
    expect(res.clearCookie).toHaveBeenCalled();
  });
});
