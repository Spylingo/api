import { HttpException } from "@nestjs/common";
import { compare, hash } from "bcrypt";
import { AccountService } from "./account.service";

type Row = Record<string, any>;

function setup(seed: Row[] = []) {
  const users: Row[] = seed.map((u, i) => ({ id: i + 1, type: { type: "user", level: 1 }, ...u }));
  let nextId = users.length + 1;
  const userRepo = {
    findOne: async ({ where }: Row) =>
      users.find((u) => Object.entries(where).every(([k, v]) => u[k] === v)) ?? null,
    find: async () => [...users],
    delete: async (id: number) => void users.splice(users.findIndex((u) => u.id === id), 1),
    update: async (id: number, patch: Row) => void Object.assign(users.find((u) => u.id === id)!, patch),
    save: async (u: Row) => {
      if (!u.id) {
        u.id = nextId++;
        users.push(u);
      }
      return u;
    },
    createQueryBuilder: () => {
      let needle = "";
      const qb: Row = {
        where: (_sql: string, p: Row) => {
          needle = String(p.nickname).toLowerCase();
          return qb;
        },
        getOne: async () => users.find((u) => String(u.username).toLowerCase() === needle) ?? null,
      };
      return qb;
    },
  };
  const typeRepo = { findOne: async () => ({ id: 1, type: "user", level: 1 }) };
  const sent: { kind: string; to: string; vars: Row }[] = [];
  const mail = { send: async (kind: string, to: string, vars: Row) => void sent.push({ kind, to, vars }) };
  const issued: Row[] = [];
  let checkResult: string = "ok";
  const codes = {
    issue: async (userId: number, purpose: string) => {
      issued.push({ userId, purpose });
      return "123456";
    },
    check: async () => checkResult,
    assertCanSend: async () => undefined,
    logSend: async () => undefined,
  };
  const store = new Map<string, unknown>();
  const redis = {
    set: async (k: string, v: unknown) => void store.set(k, v),
    get: async (k: string) => store.get(k) ?? null,
    delete: async (k: string) => void store.delete(k),
  };
  const destroyed: Row[] = [];
  const session = { destroyOthers: async (id: number, keep?: string) => void destroyed.push({ id, keep }) };
  const turnstile = { verify: async () => true };
  let profile: Row | Error = { sub: "g-1", email: "gina@gmail.com", name: "Gina Lee" };
  const google = {
    verifyIdToken: async () => {
      if (profile instanceof Error) throw profile;
      return profile;
    },
  };
  const svc = new AccountService(
    userRepo as any,
    typeRepo as any,
    codes as any,
    mail as any,
    redis as any,
    session as any,
    turnstile as any,
    google as any,
  );
  return { svc, setProfile: (p: Row | Error) => (profile = p), users, sent, issued, store, destroyed, setCheck: (r: string) => (checkResult = r) };
}

const reg = {
  email: "Foo@Mail.com",
  nickname: "Ivan",
  birthDate: "2000-01-01",
  password: "abcdefg1",
  color: "#ff0000",
  consent: true as const,
};
const ctx = { ip: "1.1.1.1", lang: "uk" };

async function fail(p: Promise<unknown>): Promise<HttpException> {
  try {
    await p;
  } catch (e) {
    return e as HttpException;
  }
  throw new Error("expected a rejection");
}

describe("AccountService.register", () => {
  it("creates an unverified user, hashes the password and sends the verify letter", async () => {
    const t = setup();
    const r = await t.svc.register(reg, ctx);
    expect(r.data).toEqual({ next: "verify", email: "foo@mail.com", ticket: expect.stringMatching(/^[0-9a-f]{64}$/) });
    const u = t.users[0];
    expect(u.email).toBe("foo@mail.com");
    expect(u.username).toBe("Ivan");
    expect(u.emailVerifiedAt).toBeNull();
    expect(u.password).not.toBe("abcdefg1");
    expect(await compare("abcdefg1", u.password)).toBe(true);
    expect(t.sent).toEqual([
      { kind: "verify", to: "foo@mail.com", vars: expect.objectContaining({ code: "123456", nickname: "Ivan" }) },
    ]);
  });

  it("a duplicate email in another case is 409", async () => {
    const t = setup([{ username: "other", email: "foo@mail.com" }]);
    const e = await fail(t.svc.register({ ...reg, email: " FOO@MAIL.COM " }, ctx));
    expect(e.getStatus()).toBe(409);
    expect(t.users).toHaveLength(1);
  });

  it("a duplicate nickname in another case is 409 with three free suggestions", async () => {
    const t = setup([{ username: "ivan", email: "x@y.co" }]);
    const e = await fail(t.svc.register(reg, ctx));
    expect(e.getStatus()).toBe(409);
    const body = e.getResponse() as Row;
    expect(body.suggestions).toHaveLength(3);
    expect(t.users).toHaveLength(1);
  });

  it("an invalid nickname or password is 400", async () => {
    const t = setup();
    expect((await fail(t.svc.register({ ...reg, nickname: "a b" }, ctx))).getStatus()).toBe(400);
    expect((await fail(t.svc.register({ ...reg, password: "abcdefgh" }, ctx))).getStatus()).toBe(400);
  });
});

describe("AccountService.verify", () => {
  it("a right code sets emailVerifiedAt, sends welcome and returns the user", async () => {
    const t = setup([{ username: "ivan", email: "foo@mail.com", emailVerifiedAt: null }]);
    const r = await t.svc.verify({ email: "Foo@mail.com", code: "123456" }, ctx);
    expect(t.users[0].emailVerifiedAt).toBeInstanceOf(Date);
    expect(t.sent.map((s) => s.kind)).toEqual(["welcome"]);
    expect(r.data.user.id).toBe(1);
  });

  it("a wrong code is 400, a locked one 429, an expired one 410", async () => {
    const t = setup([{ username: "ivan", email: "foo@mail.com", emailVerifiedAt: null }]);
    t.setCheck("invalid");
    expect((await fail(t.svc.verify({ email: "foo@mail.com", code: "000000" }, ctx))).getStatus()).toBe(400);
    t.setCheck("locked");
    expect((await fail(t.svc.verify({ email: "foo@mail.com", code: "000000" }, ctx))).getStatus()).toBe(429);
    t.setCheck("expired");
    expect((await fail(t.svc.verify({ email: "foo@mail.com", code: "000000" }, ctx))).getStatus()).toBe(410);
    expect(t.users[0].emailVerifiedAt).toBeNull();
  });

  it("an unknown email answers like a wrong code", async () => {
    const t = setup();
    expect((await fail(t.svc.verify({ email: "no@mail.com", code: "123456" }, ctx))).getStatus()).toBe(400);
  });
});

describe("AccountService.resetRequest", () => {
  it("answers the same for an existing and a missing account", async () => {
    const t = setup([{ username: "ivan", email: "foo@mail.com", emailVerifiedAt: new Date(), password: "x" }]);
    const a = await t.svc.resetRequest({ email: "foo@mail.com" }, ctx);
    const b = await t.svc.resetRequest({ email: "nobody@mail.com" }, ctx);
    const c = await t.svc.resetRequest({ nickname: "IVAN" }, ctx);
    const d = await t.svc.resetRequest({ nickname: "nobody" }, ctx);
    expect(a).toEqual(b);
    expect(a).toEqual(c);
    expect(a).toEqual(d);
    expect(t.sent.map((s) => [s.kind, s.to])).toEqual([
      ["reset", "foo@mail.com"],
      ["reset", "foo@mail.com"],
    ]);
  });

  it("a Google-only account gets the googleOnly letter and no code", async () => {
    const t = setup([{ username: "ivan", email: "foo@mail.com", emailVerifiedAt: new Date(), password: null }]);
    await t.svc.resetRequest({ email: "foo@mail.com" }, ctx);
    expect(t.sent.map((s) => s.kind)).toEqual(["googleOnly"]);
    expect(t.issued).toHaveLength(0);
  });

  it("an unverified account gets nothing", async () => {
    const t = setup([{ username: "ivan", email: "foo@mail.com", emailVerifiedAt: null, password: "x" }]);
    await t.svc.resetRequest({ email: "foo@mail.com" }, ctx);
    expect(t.sent).toHaveLength(0);
  });

  it("needs an email or a nickname", async () => {
    expect((await fail(setup().svc.resetRequest({}, ctx))).getStatus()).toBe(400);
  });
});

describe("AccountService reset flow", () => {
  const seed = [{ username: "ivan", email: "foo@mail.com", emailVerifiedAt: new Date(), password: "old" }];

  it("verify gives a ticket, complete changes the password once", async () => {
    const t = setup(seed);
    const { data } = await t.svc.resetVerify({ email: "foo@mail.com", code: "123456" });
    expect(data.ticket).toMatch(/^[0-9a-f]{64}$/);
    await t.svc.resetComplete({ ticket: data.ticket, password: "newpass99" }, "sid-1");
    expect(await compare("newpass99", t.users[0].password)).toBe(true);
    expect(t.sent.map((s) => s.kind)).toEqual(["changed"]);
    expect(t.destroyed).toEqual([{ id: 1, keep: "sid-1" }]);
    expect((await fail(t.svc.resetComplete({ ticket: data.ticket, password: "another99" }))).getStatus()).toBe(400);
  });

  it("logoutOthers=false keeps the other sessions", async () => {
    const t = setup(seed);
    const { data } = await t.svc.resetVerify({ nickname: "ivan", code: "123456" });
    await t.svc.resetComplete({ ticket: data.ticket, password: "newpass99", logoutOthers: false });
    expect(t.destroyed).toHaveLength(0);
  });

  it("a wrong code gives no ticket", async () => {
    const t = setup(seed);
    t.setCheck("invalid");
    expect((await fail(t.svc.resetVerify({ email: "foo@mail.com", code: "000000" }))).getStatus()).toBe(400);
    expect(t.store.size).toBe(0);
  });

  it("a weak password is refused and the ticket survives", async () => {
    const t = setup(seed);
    const { data } = await t.svc.resetVerify({ email: "foo@mail.com", code: "123456" });
    expect((await fail(t.svc.resetComplete({ ticket: data.ticket, password: "short1" }))).getStatus()).toBe(400);
    await t.svc.resetComplete({ ticket: data.ticket, password: "newpass99" });
    expect(await compare("newpass99", t.users[0].password)).toBe(true);
  });
});

describe("AccountService.migrate", () => {
  it("an old account gets an email, a birth date from dateRecover and a code", async () => {
    const t = setup([{ username: "old", email: null, dateRecover: new Date("1999-05-05") }]);
    const r = await t.svc.migrate(1, { email: "Old@Mail.com" }, ctx);
    expect(r.data).toEqual({ next: "verify", email: "old@mail.com" });
    expect(t.users[0].email).toBe("old@mail.com");
    expect(t.users[0].birthDate).toEqual(new Date("1999-05-05"));
    expect(t.users[0].emailVerifiedAt).toBeNull();
    expect(t.sent.map((s) => s.kind)).toEqual(["verify"]);
  });

  it("an email of another account is 409", async () => {
    const t = setup([
      { username: "old", email: null },
      { username: "taken", email: "old@mail.com" },
    ]);
    expect((await fail(t.svc.migrate(1, { email: "old@mail.com" }, ctx))).getStatus()).toBe(409);
  });

  it("a verified account cannot migrate again", async () => {
    const t = setup([{ username: "old", email: "a@b.co", emailVerifiedAt: new Date() }]);
    expect((await fail(t.svc.migrate(1, { email: "c@d.co" }, ctx))).getStatus()).toBe(409);
  });
});

describe("AccountService.resetComplete notice", () => {
  it("the 'password changed' letter is in the language of the page", async () => {
    const t = setup([{ username: "ivan", email: "foo@mail.com", emailVerifiedAt: new Date(), password: await hash("abcdefg1", 10) }]);
    await t.svc.resetRequest({ email: "foo@mail.com" }, ctx);
    const { data } = await t.svc.resetVerify({ email: "foo@mail.com", code: "123456" });
    await t.svc.resetComplete({ ticket: data.ticket, password: "newpass99" }, "sid", { lang: "en" });
    expect(t.sent.at(-1)).toMatchObject({ kind: "changed", vars: expect.objectContaining({ lang: "en" }) });
  });
});

describe("AccountService.signIn", () => {
  const verified = async (extra: Row = {}) => ({
    username: "Ivan",
    email: "foo@mail.com",
    emailVerifiedAt: new Date(),
    password: await hash("abcdefg1", 10),
    ...extra,
  });

  it("signs in by email or nickname, ignoring case", async () => {
    const t = setup([await verified()]);
    for (const login of ["foo@mail.com", " FOO@Mail.com", "ivan", "IVAN"]) {
      const r = await t.svc.signIn({ login, password: "abcdefg1" }, ctx);
      expect(r.data).toMatchObject({ ok: true });
    }
  });

  it("a wrong password or an unknown login is the same 401", async () => {
    const t = setup([await verified()]);
    expect((await fail(t.svc.signIn({ login: "ivan", password: "nope1234" }, ctx))).getStatus()).toBe(401);
    expect((await fail(t.svc.signIn({ login: "ghost", password: "abcdefg1" }, ctx))).getStatus()).toBe(401);
  });

  it("an unconfirmed mailbox leads to verify and opens nothing", async () => {
    const t = setup([await verified({ emailVerifiedAt: null })]);
    const r = await t.svc.signIn({ login: "ivan", password: "abcdefg1" }, ctx);
    expect(r.data).toEqual({ ok: false, next: "verify", email: "foo@mail.com", ticket: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });

  it("a mistyped address can be corrected with the ticket from sign-in or sign-up, as often as needed, and the bounce flag goes", async () => {
    const t = setup();
    const { data } = await t.svc.register({ ...reg, email: "bob@gmial.com" }, ctx);
    const first = await t.svc.migrateByTicket(data.ticket, { email: "bob@gmail.com" }, ctx);
    expect(first.data).toMatchObject({ next: "verify", email: "bob@gmail.com", ticket: data.ticket });
    t.users[0].emailStatus = "bounced"; // a bounce from the old address
    await t.svc.migrateByTicket(data.ticket, { email: "bob@gmail.org" }, ctx);
    expect(t.users[0]).toMatchObject({ email: "bob@gmail.org", emailStatus: "ok", emailVerifiedAt: null });
    expect(t.sent.at(-1)).toMatchObject({ kind: "verify", to: "bob@gmail.org" });
    // a confirmed account can never be re-pointed this way
    t.users[0].emailVerifiedAt = new Date();
    expect((await fail(t.svc.migrateByTicket(data.ticket, { email: "evil@x.co" }, ctx))).getStatus()).toBe(409);
  });

  it("an old account without a mailbox leads to migrate with a ticket", async () => {
    const t = setup([await verified({ email: null, emailVerifiedAt: null })]);
    const r = await t.svc.signIn({ login: "ivan", password: "abcdefg1" }, ctx);
    expect(r.data).toMatchObject({ ok: false, next: "migrate", ticket: expect.stringMatching(/^[0-9a-f]{64}$/) });
    const { ticket } = r.data as { ticket: string };
    const m = await t.svc.migrateByTicket(ticket, { email: "new@mail.com" }, ctx);
    expect(m.data).toEqual({ next: "verify", email: "new@mail.com", ticket });
    expect((await fail(t.svc.migrateByTicket("0".repeat(64), { email: "x@y.co" }, ctx))).getStatus()).toBe(400);
  });

  it("guests and Google-only accounts cannot use a password", async () => {
    const t = setup([
      await verified({ username: "g", email: null, type: { type: "guest", level: 0 } }),
      await verified({ username: "goo", email: "g@x.co", password: null }),
    ]);
    expect((await fail(t.svc.signIn({ login: "g", password: "abcdefg1" }, ctx))).getStatus()).toBe(401);
    expect((await fail(t.svc.signIn({ login: "g@x.co", password: "abcdefg1" }, ctx))).getStatus()).toBe(401);
  });
});

describe("AccountService.upgradeGuest", () => {
  it("turns the guest row into an unverified account and asks for the code", async () => {
    const t = setup([{ username: "guesty", type: { type: "guest", level: 0 }, guestKeyHash: "h", scores: 7 }]);
    const r = await t.svc.upgradeGuest(1, { ...reg, nickname: "Guesty" }, ctx);
    expect(r.data).toEqual({ next: "verify", email: "foo@mail.com", ticket: expect.stringMatching(/^[0-9a-f]{64}$/) });
    const u = t.users[0];
    expect(u.id).toBe(1);
    expect(u.scores).toBe(7);
    expect(u.type.type).toBe("user");
    expect(u.guestKeyHash).toBeNull();
    expect(u.emailVerifiedAt).toBeNull();
    expect(t.sent.map((s) => s.kind)).toEqual(["verify"]);
  });

  it("a taken nickname is 409, a non-guest cannot upgrade", async () => {
    const t = setup([
      { username: "guesty", type: { type: "guest", level: 0 } },
      { username: "ivan", email: "x@y.co" },
    ]);
    expect((await fail(t.svc.upgradeGuest(1, reg, ctx))).getStatus()).toBe(409);
    expect((await fail(t.svc.upgradeGuest(2, { ...reg, nickname: "other" }, ctx))).getStatus()).toBe(403);
  });
});

describe("AccountService.purgeUnverified", () => {
  const day = 86400_000;
  it("deletes fresh unverified accounts and clears the mailbox of old ones", async () => {
    const now = new Date();
    const old = new Date(now.getTime() - 10 * day);
    const t = setup([
      { username: "fresh", email: "a@a.co", emailVerifiedAt: null, emailSetAt: old, createdAt: old, scores: 0, wins: 0, lose: 0 },
      { username: "legacy", email: "b@b.co", emailVerifiedAt: null, emailSetAt: old, createdAt: new Date(now.getTime() - 500 * day), scores: 3, wins: 0, lose: 0 },
      { username: "ok", email: "c@c.co", emailVerifiedAt: new Date(), emailSetAt: old, createdAt: old, scores: 0, wins: 0, lose: 0 },
    ]);
    const r = await t.svc.purgeUnverified(now);
    expect(r).toEqual({ deleted: 1, cleared: 1 });
    expect(t.users.map((u) => u.username)).toEqual(["legacy", "ok"]);
    expect(t.users[0].email).toBeNull();
    expect(t.users[0].emailSetAt).toBeNull();
  });
});

describe("AccountService Google", () => {
  const form = { nickname: "Gina", birthDate: "2001-02-03", color: "#00ff00", consent: true as const };
  const pw = async () => hash("abcdefg1", 10);

  it("a new email asks for the missing details with a suggested nickname", async () => {
    const t = setup();
    const r = await t.svc.googleStart("tok", ctx);
    expect(r.data).toMatchObject({ ok: false, next: "googleFill", email: "gina@gmail.com", suggestion: "GinaLee" });
    expect((r.data as any).ticket).toMatch(/^[0-9a-f]{64}$/);
    expect(t.users).toHaveLength(0);
  });

  it("a known Google id signs in", async () => {
    const t = setup([{ username: "Gina", email: "gina@gmail.com", emailVerifiedAt: new Date(), googleSub: "g-1", password: null }]);
    const r = await t.svc.googleStart("tok", ctx);
    expect(r.data).toMatchObject({ ok: true });
    expect((r.data as any).user.id).toBe(1);
  });

  it("an email that already has an account asks for the password to link", async () => {
    const t = setup([{ username: "gina_old", email: "gina@gmail.com", emailVerifiedAt: new Date(), password: await pw() }]);
    const r = await t.svc.googleStart("tok", ctx);
    expect(r.data).toMatchObject({ ok: false, next: "googleLink", email: "gina@gmail.com" });
  });

  it("a bad Google token is 401", async () => {
    const t = setup();
    t.setProfile(new Error("Bad signature"));
    expect((await fail(t.svc.googleStart("bad", ctx))).getStatus()).toBe(401);
  });

  it("complete creates a verified account without a password and welcomes it", async () => {
    const t = setup();
    const { data } = (await t.svc.googleStart("tok", ctx)) as any;
    const r = await t.svc.googleComplete({ ticket: data.ticket, ...form }, ctx);
    expect(r.data.user.username).toBe("Gina");
    const u = t.users[0];
    expect(u.email).toBe("gina@gmail.com");
    expect(u.googleSub).toBe("g-1");
    expect(u.password).toBeNull();
    expect(u.emailVerifiedAt).toBeInstanceOf(Date);
    expect(t.sent.map((x) => x.kind)).toEqual(["welcome"]);
    // one ticket, one account
    expect((await fail(t.svc.googleComplete({ ticket: data.ticket, ...form }, ctx))).getStatus()).toBe(400);
  });

  it("complete with a taken nickname is 409 and keeps the ticket", async () => {
    const t = setup([{ username: "gina", email: "x@y.co" }]);
    const { data } = (await t.svc.googleStart("tok", ctx)) as any;
    const e = await fail(t.svc.googleComplete({ ticket: data.ticket, ...form }, ctx));
    expect(e.getStatus()).toBe(409);
    expect((e.getResponse() as Row).suggestions).toHaveLength(3);
    const ok2 = await t.svc.googleComplete({ ticket: data.ticket, ...form, nickname: "Gina2" }, ctx);
    expect(ok2.data.user.username).toBe("Gina2");
  });

  it("link with the right password stores the Google id, confirms the mailbox and sends linked", async () => {
    const t = setup([{ username: "old", email: "gina@gmail.com", emailVerifiedAt: null, password: await pw() }]);
    const { data } = (await t.svc.googleStart("tok", ctx)) as any;
    const r = await t.svc.googleLink({ ticket: data.ticket, password: "abcdefg1" }, ctx);
    expect(r.data.user.id).toBe(1);
    expect(t.users[0].googleSub).toBe("g-1");
    expect(t.users[0].emailVerifiedAt).toBeInstanceOf(Date);
    expect(t.sent.map((x) => x.kind)).toEqual(["linked"]);
  });

  it("link with a wrong password is 401 and the ticket dies after 5 tries", async () => {
    const t = setup([{ username: "old", email: "gina@gmail.com", emailVerifiedAt: new Date(), password: await pw() }]);
    const { data } = (await t.svc.googleStart("tok", ctx)) as any;
    for (let i = 0; i < 5; i++) {
      expect((await fail(t.svc.googleLink({ ticket: data.ticket, password: "wrongpass1" }, ctx))).getStatus()).toBe(401);
    }
    expect((await fail(t.svc.googleLink({ ticket: data.ticket, password: "abcdefg1" }, ctx))).getStatus()).toBe(400);
    expect(t.users[0].googleSub).toBeUndefined();
    expect(t.sent).toHaveLength(0);
  });

  it("an account already linked to another Google id is 409", async () => {
    const t = setup([{ username: "old", email: "gina@gmail.com", emailVerifiedAt: new Date(), password: await pw(), googleSub: "other" }]);
    const { data } = (await t.svc.googleStart("tok", ctx)) as any;
    expect((await fail(t.svc.googleLink({ ticket: data.ticket, password: "abcdefg1" }, ctx))).getStatus()).toBe(409);
  });
});
