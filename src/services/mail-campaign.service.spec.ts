import { ForbiddenException, HttpException } from "@nestjs/common";

import { MailCampaignService, assertCanTarget, fillVars, isEligible } from "./mail-campaign.service";
import { makeUnsubscribeToken, readUnsubscribeToken } from "./mail/unsubscribe-token";
import { MailMessage } from "./mail/mail.provider";
import { UnsubscribeController } from "../controllers/webhooks.controller";

type Row = Record<string, any>;

jest.mock("typeorm", () => ({
  ...jest.requireActual("typeorm"),
  In: (v: unknown[]) => ({ _type: "in", _value: v }),
}));

function repo(rows: Row[]) {
  let next = rows.reduce((n, r) => Math.max(n, r.id ?? 0), 0) + 1;
  const match = (r: Row, where: Row = {}) =>
    Object.entries(where).every(([k, v]) => (v && typeof v === "object" && v._type === "in" ? v._value.includes(r[k]) : r[k] === v));
  return {
    rows,
    create: (x: Row) => ({ ...x }),
    find: async (o: Row = {}) => rows.filter((r) => match(r, o.where)),
    findOne: async (o: Row = {}) => rows.find((r) => match(r, o.where)) ?? null,
    save: async (x: Row) => {
      if (!x.id) {
        x.id = next++;
        x.createdAt ??= new Date();
        x.total ??= 0; x.delivered ??= 0; x.opened ??= 0; x.bounced ??= 0;
        rows.push(x);
      }
      return x;
    },
    update: async (w: any, patch: Row) => {
      const hit = rows.filter((r) => (typeof w === "number" ? r.id === w : match(r, w)));
      hit.forEach((r) => Object.assign(r, patch));
      return { affected: hit.length };
    },
    increment: async (w: Row, col: string, by: number) => void rows.filter((r) => match(r, w)).forEach((r) => (r[col] += by)),
    // just the shapes the service uses: xp "distinct users since", xp "sum per user", users search
    createQueryBuilder: () => {
      let params: Row = {};
      let summed = false;
      const qb: Row = {
        select: () => qb,
        addSelect: () => ((summed = true), qb),
        where: (_s: string, p: Row) => ((params = { ...params, ...p }), qb),
        andWhere: (_s: string, p: Row) => ((params = { ...params, ...p }), qb),
        groupBy: () => qb, orderBy: () => qb, limit: () => qb,
        getRawMany: async () => {
          if (params.since) return [...new Set(rows.filter((r) => r.createdAt >= params.since).map((r) => r.userId))].map((userId) => ({ userId }));
          const out = new Map<number, number>();
          rows.filter((r) => params.ids.includes(r.userId)).forEach((r) => out.set(r.userId, (out.get(r.userId) ?? 0) + r.amount));
          void summed;
          return [...out].map(([userId, xp]) => ({ userId, xp: String(xp) }));
        },
        getMany: async () => {
          const needle = String(params.needle);
          const sub = String(params.like).replace(/^%|%$/g, "").replace(/\\/g, "");
          return rows
            .filter((u) => !!u.email && (String(u.id) === needle || u.username.toLowerCase().includes(sub) || u.email.toLowerCase().includes(sub)))
            .sort((a, b) => a.id - b.id)
            .slice(0, 10);
        },
      };
      return qb;
    },
  };
}

const user = (id: number, over: Row = {}) => ({
  id, username: `agent${id}`, email: `u${id}@mail.com`, emailVerifiedAt: new Date(), emailStatus: "ok", newsOptIn: true, ...over,
});

function setup(o: { users?: Row[]; subs?: Row[]; teachers?: Row[]; xp?: Row[]; campaigns?: Row[] } = {}) {
  const users = repo(o.users ?? []), campaigns = repo(o.campaigns ?? []);
  const sent: MailMessage[][] = [];
  const single: MailMessage[] = [];
  let failBatch = -1;
  const mail = {
    sendBatch: async (b: MailMessage[]) => {
      if (sent.length === failBatch) { sent.push([]); throw new Error("429"); }
      sent.push(b);
      return b.map(() => ({ id: "x" }));
    },
    sendRaw: async (m: MailMessage) => (single.push(m), { id: "t" }),
  };
  const svc = new MailCampaignService(
    campaigns as any, users as any, repo(o.subs ?? []) as any, repo(o.teachers ?? []) as any, repo(o.xp ?? []) as any, mail as any,
  );
  return { svc, users, campaigns, sent, single, failOn: (n: number) => (failBatch = n) };
}

const draft = (over: Row = {}) => ({ id: 1, total: 0, delivered: 0, opened: 0, bounced: 0,
  subject: "Hello {nickname}", preheader: "Rank {rank}", body: "Hi {nickname}, you are {rank}.", kind: "news",
  audience: { mode: "all" }, status: "draft", authorId: 1, ...over,
});

beforeAll(() => {
  process.env.PRIVATE_KEY = "test-private-key";
  process.env.MAIL_BATCH_DELAY_MS = "0";
  process.env.PUBLIC_API_URL = "https://api.spylingo.test";
});

describe("who may address whom", () => {
  it("a moderator (2) may write to individuals but gets 403 for a group and for everybody", () => {
    expect(() => assertCanTarget(2, { mode: "users", userIds: [1] })).not.toThrow();
    expect(() => assertCanTarget(2, { mode: "group", group: "agency" })).toThrow(ForbiddenException);
    expect(() => assertCanTarget(2, { mode: "all" }, "ВСІМ")).toThrow(ForbiddenException);
  });
  it("an administrator may do a group; 'everybody' needs the word ВСІМ (400 otherwise)", () => {
    expect(() => assertCanTarget(10, { mode: "group", group: "agency" })).not.toThrow();
    expect(() => assertCanTarget(10, { mode: "all" })).toThrow(HttpException);
    try { assertCanTarget(10, { mode: "all" }, "всім"); } catch (e) { expect((e as HttpException).getStatus()).toBe(400); }
    expect(() => assertCanTarget(10, { mode: "all" }, "ВСІМ")).not.toThrow();
  });
  it("an unknown audience mode is a 400, never 'everybody'", () => {
    expect(() => assertCanTarget(10, { mode: "everyone" as any })).toThrow(HttpException);
    expect(() => assertCanTarget(10, {} as any)).toThrow(HttpException);
  });
  it("the DTO accepts only real modes and clean ids", async () => {
    const { plainToInstance } = await import("class-transformer");
    const { validate } = await import("class-validator");
    const { CampaignDto } = await import("../controllers/admin-mail.controller");
    const base = { subject: "s", body: "b", kind: "news" };
    const bad = [{ mode: "everyone" }, { mode: "users", userIds: "5" }, { mode: "users", userIds: [1, "x"] }, { mode: "group", group: "all" }];
    for (const audience of bad) expect((await validate(plainToInstance(CampaignDto, { ...base, audience }))).length).toBeGreaterThan(0);
    for (const audience of [{ mode: "all" }, { mode: "users", userIds: [1, 2] }, { mode: "group", group: "agency", active: 30 }]) {
      expect(await validate(plainToInstance(CampaignDto, { ...base, audience }))).toEqual([]);
    }
  });
  it("create, schedule and send each re-check it", async () => {
    const s = setup({ campaigns: [draft()] });
    await expect(s.svc.create({ subject: "s", body: "b", kind: "news", audience: { mode: "group", group: "agency" } }, 1, 2)).rejects.toThrow(ForbiddenException);
    await expect(s.svc.send(1, 2, "ВСІМ")).rejects.toThrow(ForbiddenException);
    await expect(s.svc.send(1, 10)).rejects.toMatchObject({ response: { code: "CONFIRM_REQUIRED" } });
    await expect(s.svc.schedule(1, new Date(Date.now() + 1e6), 10)).rejects.toMatchObject({ response: { code: "CONFIRM_REQUIRED" } });
    expect(s.campaigns.rows[0].status).toBe("draft");
    expect(s.sent).toHaveLength(0);
  });
});

describe("audience", () => {
  const all = [
    user(1),
    user(2, { newsOptIn: false }),
    user(3, { emailVerifiedAt: null }),
    user(4, { emailStatus: "bounced" }),
    user(5, { emailStatus: "complained" }),
    user(6, { email: null }),
  ];
  it("service: confirmed and deliverable only; news: also with the consent", async () => {
    const s = setup({ users: all });
    expect((await s.svc.audience({ mode: "all" }, "service")).map((u) => u.id)).toEqual([1, 2]);
    expect((await s.svc.audience({ mode: "all" }, "news")).map((u) => u.id)).toEqual([1]);
  });
  it("named users still have to be eligible", async () => {
    const s = setup({ users: all });
    expect((await s.svc.audience({ mode: "users", userIds: [1, 2, 3, 4, 99] }, "service")).map((u) => u.id)).toEqual([1, 2]);
    expect(await s.svc.audience({ mode: "users", userIds: [] }, "service")).toEqual([]);
  });
  it("groups: agency (active subscription), teachers; and 'active in N days'", async () => {
    const day = 86_400_000;
    const s = setup({
      users: [user(1), user(2), user(3)],
      subs: [
        { userId: 1, status: "active", currentPeriodEnd: new Date(Date.now() + day) },
        { userId: 2, status: "active", currentPeriodEnd: new Date(Date.now() - day) },
        { userId: 3, status: "canceled", currentPeriodEnd: null },
      ],
      teachers: [{ userId: 2 }, { userId: 3 }],
      xp: [{ userId: 3, createdAt: new Date() }, { userId: 2, createdAt: new Date(Date.now() - 40 * day) }],
    });
    expect((await s.svc.audience({ mode: "group", group: "agency" }, "service")).map((u) => u.id)).toEqual([1]);
    expect((await s.svc.audience({ mode: "group", group: "teachers" }, "service")).map((u) => u.id)).toEqual([2, 3]);
    expect((await s.svc.audience({ mode: "group", group: "teachers", active: 30 }, "service")).map((u) => u.id)).toEqual([3]);
    await expect(s.svc.audience({ mode: "group" }, "service")).rejects.toMatchObject({ response: { code: "GROUP_REQUIRED" } });
  });
  it("isEligible is the last word", () => {
    expect(isEligible(user(1) as any, "news")).toBe(true);
    expect(isEligible(user(1, { newsOptIn: false }) as any, "news")).toBe(false);
    expect(isEligible(user(1, { newsOptIn: false }) as any, "service")).toBe(true);
  });
});

describe("sending", () => {
  it("fills {nickname} and {rank} per person, tags the campaign, and a news letter carries List-Unsubscribe", async () => {
    const s = setup({ users: [user(1), user(2)], xp: [{ userId: 2, amount: 100000 }], campaigns: [draft()] });
    await s.svc.run(1);
    const [a, b] = s.sent[0];
    expect(a.to).toBe("u1@mail.com");
    expect(a.subject).toBe("Hello agent1");
    expect(a.text).toContain("Hi agent1, you are");
    expect(a.html).toContain("Rank ");
    expect(a.tags).toEqual([{ name: "campaign", value: "1" }]);
    expect(a.headers!["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    const url = /<([^>]+)>/.exec(a.headers!["List-Unsubscribe"])![1];
    expect(url.startsWith("https://api.spylingo.test/unsubscribe?t=1.")).toBe(true);
    expect(a.html).toContain(url);
    expect(b.subject).toBe("Hello agent2");
    expect(b.text).not.toBe(a.text); // different rank
    expect(s.campaigns.rows[0]).toMatchObject({ status: "sent", total: 2 });
    expect(s.campaigns.rows[0].sentAt).toBeInstanceOf(Date);
  });

  it("a service letter has no unsubscribe and goes to people without the news consent", async () => {
    const s = setup({ users: [user(1, { newsOptIn: false })], campaigns: [draft({ kind: "service" })] });
    await s.svc.run(1);
    expect(s.sent[0]).toHaveLength(1);
    expect(s.sent[0][0].headers).toBeUndefined();
    expect(s.sent[0][0].html.toLowerCase()).not.toContain("unsubscribe");
  });

  it("escapes values put into the html", async () => {
    const s = setup({ users: [user(1, { username: "<script>x</script>" })], campaigns: [draft({ kind: "service" })] });
    await s.svc.run(1);
    expect(s.sent[0][0].html).not.toContain("<script>");
  });

  it("goes in batches of at most 100 and a failed batch does not stop the rest", async () => {
    const s = setup({ users: Array.from({ length: 250 }, (_, i) => user(i + 1)), campaigns: [draft({ audience: { mode: "all" } })] });
    s.failOn(1);
    await s.svc.run(1);
    expect(s.sent.map((b) => b.length)).toEqual([100, 0, 50]);
    expect(s.campaigns.rows[0]).toMatchObject({ status: "sent", total: 150 });
  });

  it("send claims the campaign once: a second send is refused", async () => {
    const s = setup({ users: [user(1)], campaigns: [draft()] });
    await s.svc.send(1, 10, "ВСІМ");
    await new Promise((r) => setTimeout(r, 20));
    await expect(s.svc.send(1, 10, "ВСІМ")).rejects.toMatchObject({ response: { code: "ALREADY_SENT" } });
    expect(s.sent).toHaveLength(1);
  });

  it("test goes only to the author, marked [TEST], without the campaign tag", async () => {
    const s = setup({ users: [user(1)], campaigns: [draft()] });
    expect(await s.svc.test(1, 1)).toEqual({ sentTo: "u1@mail.com" });
    expect(s.single[0].subject).toBe("[TEST] Hello agent1");
    expect(s.single[0].tags).toBeUndefined();
    expect(s.sent).toHaveLength(0);
  });
});

describe("scheduling", () => {
  it("refuses a time in the past; runDue sends only what is due, once", async () => {
    const soon = new Date(Date.now() + 60_000);
    const s = setup({
      users: [user(1)],
      campaigns: [
        draft({ id: 1, status: "draft" }),
        draft({ id: 2, status: "scheduled", scheduledAt: new Date(Date.now() - 1000), audience: { mode: "users", userIds: [1] } }),
        draft({ id: 3, status: "scheduled", scheduledAt: new Date(Date.now() + 3_600_000), audience: { mode: "users", userIds: [1] } }),
      ],
    });
    await expect(s.svc.schedule(1, new Date(Date.now() - 1000), 10, "ВСІМ")).rejects.toMatchObject({ response: { code: "SCHEDULE_IN_PAST" } });
    await s.svc.schedule(1, soon, 10, "ВСІМ");
    expect(s.campaigns.rows[0]).toMatchObject({ status: "scheduled", scheduledAt: soon });

    expect(await s.svc.runDue()).toBe(1);
    expect(s.campaigns.rows.find((c) => c.id === 2)!.status).toBe("sent");
    expect(s.campaigns.rows.find((c) => c.id === 3)!.status).toBe("scheduled");
    expect(await s.svc.runDue()).toBe(0);
    expect(s.sent).toHaveLength(1);
  });
});

describe("counters from the webhooks", () => {
  it("delivered / opened / bounced with our tag add up; foreign or unknown events are ignored", async () => {
    const s = setup({ campaigns: [draft({ id: 7 })] });
    for (const type of ["email.delivered", "email.delivered", "email.opened", "email.bounced"]) {
      await s.svc.recordEvent({ type, data: { tags: { campaign: "7" } } });
    }
    await s.svc.recordEvent({ type: "email.delivered", data: { tags: [{ name: "campaign", value: "7" }] } });
    expect(await s.svc.recordEvent({ type: "email.delivered", data: {} })).toBe(false);
    expect(await s.svc.recordEvent({ type: "email.sent", data: { tags: { campaign: "7" } } })).toBe(false);
    expect(s.campaigns.rows[0]).toMatchObject({ delivered: 3, opened: 1, bounced: 1 });
  });
});

describe("unsubscribe", () => {
  it("a valid token turns the consent off; a forged one is a 400 and changes nothing", async () => {
    const s = setup({ users: [user(1), user(2)] });
    const ok = makeUnsubscribeToken(1);
    await s.svc.unsubscribe(ok);
    expect(s.users.rows.map((u) => u.newsOptIn)).toEqual([false, true]);
    for (const bad of ["", "2", "2.AAAA", `2.${ok.split(".")[1]}`, "x.y", "1.2.3"]) {
      await expect(s.svc.unsubscribe(bad)).rejects.toMatchObject({ response: { code: "INVALID_TOKEN" } });
    }
    expect(s.users.rows[1].newsOptIn).toBe(true);
  });

  it("tokens depend on the secret", () => {
    const t = makeUnsubscribeToken(5);
    expect(readUnsubscribeToken(t)).toBe(5);
    process.env.PRIVATE_KEY = "another";
    expect(readUnsubscribeToken(t)).toBeNull();
    process.env.PRIVATE_KEY = "test-private-key";
  });

  it("GET only shows a button; POST (body or one-click query) does it", async () => {
    const s = setup({ users: [user(1)] });
    const ctrl = new UnsubscribeController(s.svc);
    const t = makeUnsubscribeToken(1);
    expect(ctrl.show(t)).toContain("<form");
    expect(s.users.rows[0].newsOptIn).toBe(true);
    await ctrl.apply("", t);
    expect(s.users.rows[0].newsOptIn).toBe(false);
    s.users.rows[0].newsOptIn = true;
    await ctrl.apply(t, undefined as any);
    expect(s.users.rows[0].newsOptIn).toBe(false);
    expect(ctrl.show('"><script>')).not.toContain("<script>");
  });
});

describe("searchUsers", () => {
  it("finds by id, nickname or address (no case), needs two characters, at most 10", async () => {
    const s = setup({ users: [user(1, { username: "Viper" }), user(2, { email: "x@viper.io" }), user(3, { email: null }), ...Array.from({ length: 12 }, (_, i) => user(10 + i, { username: `zz${i}` }))] });
    expect((await s.svc.searchUsers("VIP")).map((u) => u.id)).toEqual([1, 2]);
    expect((await s.svc.searchUsers("1")).length).toBe(0);
    expect((await s.svc.searchUsers("zz")).length).toBe(10);
    expect((await s.svc.searchUsers("agent3")).length).toBe(0); // no mailbox
    expect(Object.keys((await s.svc.searchUsers("viper"))[0]).sort()).toEqual(["email", "emailStatus", "id", "username"]);
  });
});

describe("fillVars", () => {
  it("replaces known variables and leaves the rest", () => {
    expect(fillVars("{nickname}/{rank}/{other}", { nickname: "A", rank: "B" })).toBe("A/B/{other}");
  });
});
