import { HttpException } from "@nestjs/common";
import { EmailCodeService } from "./email-code.service";
import { codeMatches } from "./account.rules";

type Row = Record<string, any>;

function codeRepo() {
  const rows: Row[] = [];
  let id = 1;
  return {
    rows,
    create: (x: Row) => ({ ...x }),
    save: async (x: Row) => {
      if (!x.id) {
        x.id = id++;
        rows.push(x);
      }
      return x;
    },
    update: async (where: Row, patch: Row) => {
      for (const r of rows) {
        if (r.userId === where.userId && r.purpose === where.purpose && r.consumedAt == null) Object.assign(r, patch);
      }
    },
    findOne: async ({ where }: Row) =>
      [...rows].reverse().find((r) => r.userId === where.userId && r.purpose === where.purpose) ?? null,
    increment: async (where: Row, col: string, by: number) => {
      const r = rows.find((x) => x.id === where.id);
      if (r) r[col] += by;
    },
  };
}

function logRepo() {
  const rows: Row[] = [];
  return {
    rows,
    create: (x: Row) => ({ ...x }),
    save: async (x: Row) => {
      x.createdAt = x.createdAt ?? new Date();
      rows.push(x);
    },
    find: async ({ where }: Row) => {
      const key = ["address", "nickname", "ip"].find((k) => k in where)!;
      const since = (where.createdAt as { value: Date }).value;
      return rows
        .filter((r) => r[key] === where[key] && r.createdAt > since)
        .sort((a, b) => b.createdAt - a.createdAt);
    },
  };
}

const T0 = new Date("2026-11-14T10:00:00Z");
const at = (s: number) => new Date(T0.getTime() + s * 1000);

describe("EmailCodeService codes", () => {
  let codes: ReturnType<typeof codeRepo>;
  let svc: EmailCodeService;
  beforeEach(() => {
    codes = codeRepo();
    svc = new EmailCodeService(codes as any, logRepo() as any);
  });

  it("issues a 6-digit code and stores only its hash", async () => {
    const c = await svc.issue(1, "verify", T0);
    expect(c).toMatch(/^\d{6}$/);
    expect(codes.rows[0].codeHash).not.toBe(c);
    expect(codeMatches(c, codes.rows[0].codeHash)).toBe(true);
    expect(await svc.check(1, "verify", c, at(10))).toBe("ok");
  });

  it("a second issue annuls the first code", async () => {
    const first = await svc.issue(1, "verify", T0);
    const second = await svc.issue(1, "verify", at(5));
    expect(codes.rows[0].consumedAt).not.toBeNull();
    if (first !== second) expect(await svc.check(1, "verify", first, at(10))).toBe("invalid");
    expect(await svc.check(1, "verify", second, at(11))).toBe("ok");
  });

  it("an expired code is rejected", async () => {
    const c = await svc.issue(1, "verify", T0);
    expect(await svc.check(1, "verify", c, at(16 * 60))).toBe("expired");
  });

  it("5 wrong tries lock the code even for the right one", async () => {
    const c = await svc.issue(1, "reset", T0);
    const wrong = c === "111111" ? "222222" : "111111";
    for (let i = 0; i < 4; i++) expect(await svc.check(1, "reset", wrong, at(i))).toBe("invalid");
    expect(await svc.check(1, "reset", wrong, at(5))).toBe("locked");
    expect(await svc.check(1, "reset", c, at(6))).toBe("locked");
  });

  it("parallel guesses cannot beat the limit: at most 5 are ever compared, even the right one is locked out", async () => {
    const c = await svc.issue(1, "reset", T0);
    const wrong = (i: number) => String(100000 + i).padStart(6, "0");
    const guesses = Array.from({ length: 40 }, (_, i) => (i === 17 ? c : wrong(i)));
    const results = await Promise.all(guesses.map((g) => svc.check(1, "reset", g, at(1))));
    expect(results).not.toContain("ok");
    expect(await svc.check(1, "reset", c, at(2))).toBe("locked");
  });

  it("a used code cannot be reused", async () => {
    const c = await svc.issue(1, "verify", T0);
    expect(await svc.check(1, "verify", c, at(1))).toBe("ok");
    expect(await svc.check(1, "verify", c, at(2))).toBe("invalid");
  });

  it("purposes do not mix", async () => {
    const c = await svc.issue(1, "verify", T0);
    expect(await svc.check(1, "reset", c, at(1))).toBe("invalid");
  });
});

describe("EmailCodeService limits", () => {
  let log: ReturnType<typeof logRepo>;
  let svc: EmailCodeService;
  const target = { address: "a@b.co", nickname: "ivan", ip: "1.1.1.1" };
  const fill = (n: number, gapS: number, from: number) => {
    for (let i = 0; i < n; i++) log.rows.push({ ...target, kind: "verify", createdAt: at(from + i * gapS) });
  };
  const retry = async (now: Date, t: Row = target, captcha = false) => {
    try {
      await svc.assertCanSend(t, "verify", captcha, now);
      return null;
    } catch (e) {
      return (e as HttpException).getResponse() as Record<string, any>;
    }
  };
  beforeEach(() => {
    log = logRepo();
    svc = new EmailCodeService(codeRepo() as any, log as any);
  });

  it("allows the first letter", async () => {
    expect(await retry(T0)).toBeNull();
  });

  it("a repeat within 60 s is 429 with retryAfter", async () => {
    log.rows.push({ ...target, kind: "verify", createdAt: at(-20) });
    const r = await retry(T0);
    expect(r?.statusCode).toBe(429);
    expect(r?.retryAfter).toBe(40);
  });

  it("the 6th letter within an hour is refused", async () => {
    fill(5, 300, -3000); // five letters in the last hour, the newest 3 min ago
    const r = await retry(T0);
    expect(r?.statusCode).toBe(429);
    expect(r?.retryAfter).toBeGreaterThan(60);
  });

  it("the 11th letter within a day is refused", async () => {
    fill(10, 7000, -80000);
    const r = await retry(T0);
    expect(r?.statusCode).toBe(429);
  });

  it("an old letter does not block", async () => {
    log.rows.push({ ...target, kind: "verify", createdAt: at(-120) });
    expect(await retry(T0)).toBeNull();
  });

  it("the IP limit asks for a captcha and accepts a solved one", async () => {
    log.rows.push({ ip: "9.9.9.9", kind: "verify", createdAt: at(-10) });
    const only = { ip: "9.9.9.9" };
    expect((await retry(T0, only))?.captcha).toBe(true);
    expect(await retry(T0, only, true)).toBeNull();
  });

  it("logSend records the letter", async () => {
    await svc.logSend(target, "reset");
    expect(log.rows).toHaveLength(1);
    expect(log.rows[0].kind).toBe("reset");
  });
});
