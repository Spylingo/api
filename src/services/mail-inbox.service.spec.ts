import { promises as fs } from "fs";
import * as os from "os";
import * as path from "path";
import { UnauthorizedException } from "@nestjs/common";

import { MailInboxService, labelFor } from "./mail-inbox.service";
import { InboundEmail } from "./mail/resend-inbound";
import { signSvix, verifySvix } from "./mail/svix";
import { WebhooksController } from "../controllers/webhooks.controller";

type Row = Record<string, any>;

const SECRET = "whsec_" + Buffer.from("test-secret-key-0123456789").toString("base64");

function repo(rows: Row[], uniqueKey?: string) {
  let next = 1;
  const match = (r: Row, where: Row) => Object.entries(where).every(([k, v]) => r[k] === v);
  return {
    rows,
    create: (x: Row) => ({ ...x }),
    findOne: async ({ where }: Row) => rows.find((r) => match(r, where)) ?? null,
    save: async (x: Row) => {
      if (uniqueKey && x[uniqueKey] && rows.some((r) => r !== x && r[uniqueKey] === x[uniqueKey])) {
        throw Object.assign(new Error("duplicate"), { code: "23505" });
      }
      if (!x.id) {
        x.id = next++;
        rows.push(x);
      }
      return x;
    },
    update: async (id: number, patch: Row) => void Object.assign(rows.find((r) => r.id === id)!, patch),
    delete: async (id: number) => void rows.splice(rows.findIndex((r) => r.id === id), 1),
  };
}

async function setup(mails: Record<string, InboundEmail>, users: Row[] = [], threads: Row[] = [], messages: Row[] = []) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mailfiles-"));
  const t = repo(threads);
  const m = repo(messages, "resendEmailId");
  const a = repo([]);
  const u = repo(users);
  const fetched: string[] = [];
  const source = {
    fetch: async (id: string) => {
      fetched.push(id);
      return mails[id];
    },
    download: async () => Buffer.from("PDFDATA"),
  };
  const svc = new MailInboxService(t as any, m as any, a as any, u as any, source, dir);
  return { svc, t, m, a, u, fetched, dir };
}

const mail = (over: Partial<InboundEmail> = {}): InboundEmail => ({
  from: "Ivan <Ivan@Mail.com>",
  to: "support@spylingo.com",
  subject: "Help",
  messageId: "<in-1@mail.com>",
  inReplyTo: null,
  references: [],
  html: "<p>hi</p>",
  text: "hi",
  attachments: [],
  ...over,
});

describe("verifySvix", () => {
  const body = '{"type":"email.received"}';
  const now = 1_800_000_000_000;
  const sig = signSvix(body, "msg_1", now / 1000, SECRET);
  const headers = { "svix-id": "msg_1", "svix-timestamp": String(now / 1000), "svix-signature": sig };

  it("accepts a correct signature, also among several", () => {
    expect(verifySvix(body, headers, SECRET, now)).toBe(true);
    expect(verifySvix(body, { ...headers, "svix-signature": `v1,AAAA ${sig}` }, SECRET, now)).toBe(true);
  });
  it("rejects a changed body, a wrong key, missing headers and a stale timestamp", () => {
    expect(verifySvix(body + " ", headers, SECRET, now)).toBe(false);
    expect(verifySvix(body, headers, "whsec_" + Buffer.from("other").toString("base64"), now)).toBe(false);
    expect(verifySvix(body, {}, SECRET, now)).toBe(false);
    expect(verifySvix(body, headers, SECRET, now + 10 * 60 * 1000)).toBe(false);
    expect(verifySvix(body, headers, "", now)).toBe(false);
  });
});

describe("WebhooksController", () => {
  const body = JSON.stringify({ type: "email.complained", data: { to: ["a@b.co"] } });
  const handled: unknown[] = [];
  const ctrl = new WebhooksController({ handle: async (e: unknown) => (handled.push(e), { handled: true }) } as any, { recordEvent: async () => false } as any);
  const req = (headers: Row) => ({ rawBody: Buffer.from(body), headers }) as any;

  beforeEach(() => {
    process.env.RESEND_WEBHOOK_SECRET = SECRET;
    handled.length = 0;
  });

  it("401 on a bad signature and does not touch the inbox", async () => {
    await expect(ctrl.resend(req({ "svix-id": "x", "svix-timestamp": String(Date.now() / 1000), "svix-signature": "v1,AAAA" }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(handled).toHaveLength(0);
  });

  it("401 when the secret is not configured", async () => {
    delete process.env.RESEND_WEBHOOK_SECRET;
    const ts = Date.now() / 1000;
    await expect(
      ctrl.resend(req({ "svix-id": "x", "svix-timestamp": String(ts), "svix-signature": signSvix(body, "x", ts, SECRET) })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("passes a signed event to the inbox", async () => {
    const ts = Math.floor(Date.now() / 1000);
    const res = await ctrl.resend(req({ "svix-id": "x", "svix-timestamp": String(ts), "svix-signature": signSvix(body, "x", ts, SECRET) }));
    expect(res).toEqual({ ok: true, handled: true });
    expect(handled).toHaveLength(1);
  });
});

describe("MailInboxService", () => {
  it("a repeated email.received makes one message and reads Resend once", async () => {
    const s = await setup({ e1: mail() });
    await s.svc.handle({ type: "email.received", data: { email_id: "e1" } });
    await s.svc.handle({ type: "email.received", data: { email_id: "e1" } });
    expect(s.m.rows).toHaveLength(1);
    expect(s.t.rows).toHaveLength(1);
    expect(s.fetched).toEqual(["e1"]);
  });

  it("two parallel deliveries of the same event still keep one message", async () => {
    const s = await setup({ e1: mail() });
    await Promise.all([s.svc.ingestReceived("e1"), s.svc.ingestReceived("e1")]);
    expect(s.m.rows).toHaveLength(1);
    expect(s.t.rows).toHaveLength(1);
  });

  it("a reply to a known message_id lands in its thread and reopens it", async () => {
    const s = await setup(
      { e2: mail({ messageId: "<in-2@mail.com>", inReplyTo: "<out-1@spylingo.com>", subject: "Re: Help" }) },
      [],
      [{ id: 7, peerEmail: "ivan@mail.com", status: "answered", label: "support", subject: "Help" }],
      [{ id: 1, threadId: 7, direction: "out", messageId: "<out-1@spylingo.com>", resendEmailId: "o1" }],
    );
    const msg = await s.svc.ingestReceived("e2");
    expect(msg.threadId).toBe(7);
    expect(s.t.rows).toHaveLength(1);
    expect(s.t.rows[0].status).toBe("new");
  });

  it("finds the thread through References when In-Reply-To is unknown", async () => {
    const s = await setup(
      { e3: mail({ inReplyTo: "<unknown@x>", references: ["<root@x>", "<out-1@spylingo.com>"] }) },
      [],
      [{ id: 3, peerEmail: "ivan@mail.com", status: "answered", label: "support", subject: "Help" }],
      [{ id: 1, threadId: 3, direction: "out", messageId: "<out-1@spylingo.com>", resendEmailId: "o1" }],
    );
    expect((await s.svc.ingestReceived("e3")).threadId).toBe(3);
  });

  it("a spam thread stays spam when the peer writes again", async () => {
    const s = await setup(
      { e4: mail({ inReplyTo: "<out-1@spylingo.com>" }) },
      [],
      [{ id: 3, peerEmail: "ivan@mail.com", status: "spam", label: "support", subject: "Help" }],
      [{ id: 1, threadId: 3, direction: "out", messageId: "<out-1@spylingo.com>", resendEmailId: "o1" }],
    );
    await s.svc.ingestReceived("e4");
    expect(s.t.rows[0].status).toBe("spam");
  });

  it("a new letter opens a thread, links the user by email and labels it", async () => {
    const s = await setup({ e5: mail({ to: "School <school@spylingo.com>" }) }, [{ id: 42, email: "ivan@mail.com" }]);
    await s.svc.ingestReceived("e5");
    expect(s.t.rows[0]).toMatchObject({ peerEmail: "ivan@mail.com", peerUserId: 42, label: "school", status: "new" });
    expect(s.m.rows[0]).toMatchObject({ direction: "in", from: "ivan@mail.com", to: "school@spylingo.com" });
  });

  it("labels", () => {
    expect(labelFor({ from: "x@y.z", to: "support@spylingo.com" })).toBe("support");
    expect(labelFor({ from: "x@y.z", to: "academy@spylingo.com" })).toBe("school");
    expect(labelFor({ from: "MAILER-DAEMON@mx.google.com", to: "support@spylingo.com" })).toBe("bounce");
  });

  it("stores attachments in our own storage and survives a failing download", async () => {
    const s = await setup({
      e6: mail({
        attachments: [
          { name: "../evil name.pdf", contentType: "application/pdf", size: 7, downloadUrl: "https://r/1" },
          { name: "broken.png", contentType: "image/png", size: 1, downloadUrl: "https://r/2" },
        ],
      }),
    });
    let n = 0;
    (s.svc as any).source.download = async () => {
      if (++n === 2) throw new Error("gone");
      return Buffer.from("PDFDATA");
    };
    await s.svc.ingestReceived("e6");
    expect(s.a.rows).toHaveLength(1);
    const saved = s.a.rows[0];
    expect(saved.path.startsWith("..")).toBe(false);
    expect(saved.path).not.toContain("/..");
    expect(await fs.readFile(path.join(s.dir, saved.path), "utf8")).toBe("PDFDATA");
    expect(s.m.rows).toHaveLength(1);
  });

  it("email.bounced sets the user's emailStatus and the outgoing message status", async () => {
    const s = await setup({}, [{ id: 1, email: "a@b.co", emailStatus: "ok", newsOptIn: true }], [], [
      { id: 5, threadId: 1, direction: "out", resendEmailId: "o9", deliveryStatus: "sent" },
    ]);
    await s.svc.handle({ type: "email.bounced", data: { email_id: "o9", to: ["A@B.co"] } });
    expect(s.u.rows[0]).toMatchObject({ emailStatus: "bounced", newsOptIn: true });
    expect(s.m.rows[0].deliveryStatus).toBe("bounced");
  });

  it("a transient bounce does not flag the address", async () => {
    const s = await setup({}, [{ id: 1, email: "a@b.co", emailStatus: "ok", newsOptIn: true }]);
    await s.svc.handle({ type: "email.bounced", data: { email_id: "x", to: ["a@b.co"], bounce: { type: "Transient" } } });
    expect(s.u.rows[0].emailStatus).toBe("ok");
    await s.svc.handle({ type: "email.bounced", data: { email_id: "x", to: ["a@b.co"], bounce: { type: "Permanent" } } });
    expect(s.u.rows[0].emailStatus).toBe("bounced");
  });

  it("email.complained sets complained and turns news off", async () => {
    const s = await setup({}, [{ id: 1, email: "a@b.co", emailStatus: "ok", newsOptIn: true }]);
    await s.svc.handle({ type: "email.complained", data: { email_id: "x", to: ["a@b.co"] } });
    expect(s.u.rows[0]).toMatchObject({ emailStatus: "complained", newsOptIn: false });
  });

  it("email.delivered marks an outgoing message; unknown events are ignored", async () => {
    const s = await setup({}, [], [], [{ id: 5, threadId: 1, direction: "out", resendEmailId: "o9", deliveryStatus: "sent" }]);
    expect(await s.svc.handle({ type: "email.delivered", data: { email_id: "o9" } })).toEqual({ handled: true });
    expect(s.m.rows[0].deliveryStatus).toBe("delivered");
    expect(await s.svc.handle({ type: "email.opened", data: {} })).toEqual({ handled: false });
  });
});
