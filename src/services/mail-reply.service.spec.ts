import { promises as fs } from "fs";
import * as os from "os";
import * as path from "path";
import { ExecutionContext, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { MailReplyService } from "./mail-reply.service";
import { MailInboxService, normalizeSubject } from "./mail-inbox.service";
import { AdminAuthGuard, AdminAuth } from "../middleware/admin-auth.guard";
import { MailMessage } from "./mail/mail.provider";
import { renderReply } from "./mail/reply-template";

type Row = Record<string, any>;

const isOp = (v: any) => v && typeof v === "object" && "_type" in v;
function repo(rows: Row[]) {
  let next = rows.reduce((n, r) => Math.max(n, r.id ?? 0), 0) + 1;
  const match = (r: Row, where: Row = {}) =>
    Object.entries(where).every(([k, v]) => {
      if (isOp(v)) {
        const op = v as any;
        if (op._type === "in") return op._value.includes(r[k]);
        if (op._type === "ilike") return String(r[k]).toLowerCase().includes(String(op._value).replace(/%/g, "").toLowerCase());
        return true;
      }
      return r[k] === v;
    });
  const some = (r: Row, where: any) => (Array.isArray(where) ? where.some((w) => match(r, w)) : match(r, where));
  const sort = (list: Row[], order: Row = {}) => {
    const [k, dir] = Object.entries(order)[0] ?? [];
    return k ? [...list].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (dir === "DESC" ? -1 : 1)) : list;
  };
  return {
    rows,
    create: (x: Row) => ({ ...x }),
    find: async (o: Row = {}) => sort(rows.filter((r) => some(r, o.where)), o.order),
    findOne: async (o: Row = {}) => rows.find((r) => some(r, o.where)) ?? null,
    findAndCount: async (o: Row = {}) => {
      const all = sort(rows.filter((r) => some(r, o.where)), o.order);
      return [all.slice(o.skip ?? 0, (o.skip ?? 0) + (o.take ?? all.length)), all.length];
    },
    count: async (o: Row = {}) => rows.filter((r) => some(r, o.where)).length,
    save: async (x: Row) => {
      if (!x.id) {
        x.id = next++;
        x.createdAt ??= new Date(2026, 0, 1, 0, 0, x.id);
        rows.push(x);
      }
      return x;
    },
    update: async (id: number, patch: Row) => void Object.assign(rows.find((r) => r.id === id)!, patch),
  };
}

// stand-ins for typeorm's ILike / In, readable by the repo above
jest.mock("typeorm", () => ({
  ...jest.requireActual("typeorm"),
  ILike: (v: string) => ({ _type: "ilike", _value: v }),
  In: (v: unknown[]) => ({ _type: "in", _value: v }),
}));

async function setup(threads: Row[], messages: Row[] = [], users: Row[] = []) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "reply-"));
  const sent: MailMessage[] = [];
  let failWith: Error | null = null;
  const mail = {
    sendRaw: async (m: MailMessage) => {
      if (failWith) throw failWith;
      sent.push(m);
      return { id: "re_123" };
    },
  };
  const t = repo(threads), m = repo(messages), a = repo([]), u = repo(users);
  const svc = new MailReplyService(t as any, m as any, a as any, u as any, mail as any, dir);
  return { svc, t, m, a, u, sent, dir, fail: (e: Error) => (failWith = e) };
}

const thread = (over: Row = {}) => ({ id: 1, subject: "Help", peerEmail: "ivan@mail.com", peerUserId: null, label: "support", status: "new", lastAt: new Date(2026, 0, 1), ...over });
const inMsg = (over: Row = {}) => ({ id: 1, threadId: 1, direction: "in", messageId: "<in-1@mail.com>", from: "ivan@mail.com", to: "support@spylingo.com", subject: "Help", createdAt: new Date(2026, 0, 1), ...over });

describe("MailReplyService.reply", () => {
  beforeEach(() => {
    process.env.MAIL_FROM_SUPPORT = "Spylingo Support <support@spylingo.test>";
  });

  it("sends from support with In-Reply-To of the last incoming letter and the whole chain in References", async () => {
    const s = await setup(
      [thread()],
      [
        inMsg({ id: 1, messageId: "<in-1@mail.com>" }),
        { id: 2, threadId: 1, direction: "out", messageId: "<out-1@spylingo.test>", createdAt: new Date(2026, 0, 2) },
        inMsg({ id: 3, messageId: "<in-2@mail.com>", createdAt: new Date(2026, 0, 3) }),
      ],
    );
    await s.svc.reply(1, 77, { text: "Hello!\n\nWe fixed it." });
    const sent = s.sent[0];
    expect(sent.from).toBe("Spylingo Support <support@spylingo.test>");
    expect(sent.to).toBe("ivan@mail.com");
    expect(sent.subject).toBe("Re: Help");
    expect(sent.headers!["In-Reply-To"]).toBe("<in-2@mail.com>");
    expect(sent.headers!["References"]).toBe("<in-1@mail.com> <out-1@spylingo.test> <in-2@mail.com>");
    expect(sent.headers!["Message-ID"]).toMatch(/^<[0-9a-f]{24}@spylingo\.test>$/);
    expect(sent.text).toBe("Hello!\n\nWe fixed it.");
  });

  it("stores the answer, marks the thread answered and records the author and the delivery status", async () => {
    const s = await setup([thread()], [inMsg()]);
    await s.svc.reply(1, 77, { text: "Hi" });
    const out = s.m.rows.find((r) => r.direction === "out")!;
    expect(out).toMatchObject({ threadId: 1, authorId: 77, resendEmailId: "re_123", deliveryStatus: "sent", to: "ivan@mail.com" });
    expect(out.messageId).toBe(s.sent[0].headers!["Message-ID"]);
    expect(s.t.rows[0].status).toBe("answered");
  });

  it("does not double the Re: prefix", async () => {
    const s = await setup([thread({ subject: "Re: Help" })], [inMsg()]);
    await s.svc.reply(1, 1, { text: "x" });
    expect(s.sent[0].subject).toBe("Re: Help");
  });

  it("a failed send throws and leaves the thread and messages untouched", async () => {
    const s = await setup([thread()], [inMsg()]);
    s.fail(new Error("Resend responded 422"));
    await expect(s.svc.reply(1, 1, { text: "x" })).rejects.toThrow("Resend responded 422");
    expect(s.m.rows).toHaveLength(1);
    expect(s.t.rows[0].status).toBe("new");
  });

  it("refuses an empty text, too many files, and an address that bounced or complained", async () => {
    const s = await setup([thread({ peerUserId: 5 })], [inMsg()], [{ id: 5, email: "ivan@mail.com", emailStatus: "bounced" }]);
    await expect(s.svc.reply(1, 1, { text: "  " })).rejects.toMatchObject({ response: { code: "EMPTY_REPLY" } });
    const f = { name: "a.txt", contentBase64: "QQ==" };
    await expect(s.svc.reply(1, 1, { text: "x", attachments: Array(6).fill(f) })).rejects.toMatchObject({ response: { code: "TOO_MANY_FILES" } });
    await expect(s.svc.reply(1, 1, { text: "x" })).rejects.toMatchObject({ response: { code: "ADDRESS_NOT_DELIVERABLE" } });
    expect(s.sent).toHaveLength(0);
  });

  it("attaches files to the letter and keeps a copy in our storage under a safe name", async () => {
    const s = await setup([thread()], [inMsg()]);
    const b64 = Buffer.from("INVOICE").toString("base64");
    await s.svc.reply(1, 1, { text: "see file", attachments: [{ name: "../inv oice.pdf", contentType: "application/pdf", contentBase64: b64 }] });
    expect(s.sent[0].attachments).toEqual([{ filename: "inv oice.pdf", content: b64 }]);
    const saved = s.a.rows[0];
    expect(saved.path.includes("..")).toBe(false);
    expect(await fs.readFile(path.join(s.dir, saved.path), "utf8")).toBe("INVOICE");
    expect(await s.svc.attachment(saved.id)).toMatchObject({ name: "../inv oice.pdf", contentType: "application/pdf" });
  });

  it("a poisoned attachment path does not read outside the storage", async () => {
    const s = await setup([thread()]);
    s.a.rows.push({ id: 9, messageId: 1, name: "x", contentType: "text/plain", size: 1, path: "../../etc/passwd" });
    await expect(s.svc.attachment(9)).rejects.toMatchObject({ response: { code: "ATTACHMENT_NOT_FOUND" } });
  });
});

describe("MailReplyService.list / get / patch", () => {
  const rows = () => [
    thread({ id: 1, status: "new", label: "support", subject: "Login problem", lastAt: new Date(2026, 0, 5) }),
    thread({ id: 2, status: "answered", label: "school", subject: "Заявка школи: Ліцей", peerEmail: "irina@lyceum.ua", lastAt: new Date(2026, 0, 4) }),
    thread({ id: 3, status: "archived", label: "support", subject: "Old", lastAt: new Date(2026, 0, 3) }),
    thread({ id: 4, status: "spam", label: "support", subject: "Buy now", lastAt: new Date(2026, 0, 2) }),
    thread({ id: 5, status: "new", label: "school", subject: "School 2", lastAt: new Date(2026, 0, 1) }),
  ];
  const ids = (r: { items: Row[] }) => r.items.map((x) => x.id);

  it("all hides archived and spam, newest first; unread counts the new ones", async () => {
    const s = await setup(rows());
    const r = await s.svc.list();
    expect(ids(r)).toEqual([1, 2, 5]);
    expect(r.unread).toBe(2);
  });

  it("filters: unread, school, support, archive, spam", async () => {
    const s = await setup(rows());
    expect(ids(await s.svc.list({ filter: "unread" }))).toEqual([1, 5]);
    expect(ids(await s.svc.list({ filter: "school" }))).toEqual([2, 5]);
    expect(ids(await s.svc.list({ filter: "support" }))).toEqual([1]);
    expect(ids(await s.svc.list({ filter: "archive" }))).toEqual([3]);
    expect(ids(await s.svc.list({ filter: "spam" }))).toEqual([4]);
  });

  it("searches by subject or address, and pages", async () => {
    const s = await setup(rows());
    expect(ids(await s.svc.list({ q: "lyceum" }))).toEqual([2]);
    expect(ids(await s.svc.list({ q: "login" }))).toEqual([1]);
    const page2 = await s.svc.list({ pageSize: 2, page: 2 });
    expect(ids(page2)).toEqual([5]);
    expect(page2.total).toBe(3);
  });

  it("get returns the messages in order with their files and the linked user; patch changes status and label", async () => {
    const s = await setup(
      [thread({ peerUserId: 5 })],
      [inMsg({ id: 1 }), { id: 2, threadId: 1, direction: "out", createdAt: new Date(2026, 0, 2) }],
      [{ id: 5, username: "ivan", emailStatus: "ok" }],
    );
    s.a.rows.push({ id: 1, messageId: 1, name: "a.png", contentType: "image/png", size: 3, path: "1/a.png" });
    const g = await s.svc.get(1);
    expect(g.messages.map((m) => m.id)).toEqual([1, 2]);
    expect(g.messages[0].attachments).toHaveLength(1);
    expect(g.user).toMatchObject({ id: 5, username: "ivan" });
    await s.svc.patch(1, { status: "archived", label: "school" });
    expect(s.t.rows[0]).toMatchObject({ status: "archived", label: "school" });
    await expect(s.svc.get(99)).rejects.toMatchObject({ response: { code: "THREAD_NOT_FOUND" } });
  });
});

describe("reply template", () => {
  it("escapes html and keeps paragraphs; branded wraps in the card", () => {
    const plain = renderReply("a <b>x</b>\n\nsecond", false);
    expect(plain.html).not.toContain("<b>x</b>");
    expect(plain.html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(plain.html.match(/<p /g)).toHaveLength(2);
    const branded = renderReply("hi", true);
    expect(branded.html).toContain("Spy</b>lingo");
    expect(branded.html).toContain('width="600"');
  });
});

describe("a reply from the user finds its thread", () => {
  it("normalizes subjects", () => {
    expect(normalizeSubject("Re: RE: Help ")).toBe("help");
    expect(normalizeSubject("Відп: Fwd: X")).toBe("x");
  });

  it("without any header, 'Re: <subject>' from the same address joins the open thread", async () => {
    const threads = repo([thread({ id: 4, status: "answered" })]);
    const messages = repo([]);
    const inbox = new MailInboxService(
      threads as any, messages as any, repo([]) as any, repo([]) as any,
      { fetch: async () => ({ from: "Ivan <ivan@mail.com>", to: "support@spylingo.com", subject: "RE: Help", messageId: "<x@y>", inReplyTo: null, references: [], html: null, text: "t", attachments: [] }), download: async () => Buffer.alloc(0) },
      os.tmpdir(),
    );
    const msg = await inbox.ingestReceived("e1");
    expect(msg.threadId).toBe(4);
    expect(threads.rows).toHaveLength(1);
  });

  it("a new subject from the same address opens a new thread", async () => {
    const threads = repo([thread({ id: 4, status: "answered" })]);
    const inbox = new MailInboxService(
      threads as any, repo([]) as any, repo([]) as any, repo([]) as any,
      { fetch: async () => ({ from: "ivan@mail.com", to: "support@spylingo.com", subject: "Another question", messageId: "<z@y>", inReplyTo: null, references: [], html: null, text: "t", attachments: [] }), download: async () => Buffer.alloc(0) },
      os.tmpdir(),
    );
    await inbox.ingestReceived("e2");
    expect(threads.rows).toHaveLength(2);
  });
});

describe("AdminAuthGuard on the admin mail routes", () => {
  class Probe {
    @AdminAuth(2)
    handler() {}
  }
  const run = async (resolve: () => unknown, method: string) => {
    const log = jest.fn();
    const guard = new AdminAuthGuard(new Reflector(), { resolve: async () => resolve(), log } as any);
    const request: Row = { method, originalUrl: "/admin/mail/threads/1/reply" };
    const ctx = {
      getHandler: () => Probe.prototype.handler,
      getClass: () => Probe,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { result: guard.canActivate(ctx), log, request };
  };

  it("401 without an admin session (the game cookie does not count)", async () => {
    const r = await run(() => null, "POST");
    await expect(r.result).rejects.toBeInstanceOf(UnauthorizedException);
    expect(r.log).not.toHaveBeenCalled();
  });

  it("403 below the moderator level", async () => {
    const r = await run(() => ({ sub: { id: 1, level: 1 } }), "POST");
    await expect(r.result).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("a reply (POST) and a status change (PATCH) are written to the audit log, a read (GET) is not", async () => {
    for (const method of ["POST", "PATCH"]) {
      const r = await run(() => ({ sub: { id: 7, level: 2 } }), method);
      await expect(r.result).resolves.toBe(true);
      expect(r.log).toHaveBeenCalledWith(expect.anything(), method, 7, "/admin/mail/threads/1/reply");
    }
    const get = await run(() => ({ sub: { id: 7, level: 2 } }), "GET");
    await expect(get.result).resolves.toBe(true);
    expect(get.log).not.toHaveBeenCalled();
  });
});
