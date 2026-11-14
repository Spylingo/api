import { HttpException, HttpStatus, Inject, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { promises as fs } from "fs";
import * as path from "path";
import { randomBytes } from "crypto";
import { ILike, In, Repository } from "typeorm";

import { MailAttachmentEntity, MailMessageEntity, MailThreadEntity, UserEntity } from "@entities";
import { MailService } from "./mail/mail.service";
import { safeName } from "./mail/safe-name";
import { renderReply } from "./mail/reply-template";
import { MAIL_FILES_DIR } from "./mail-inbox.service";

const fail = (status: HttpStatus, code: string) => new HttpException({ statusCode: status, message: code, code }, status);

export type ThreadFilter = "all" | "unread" | "school" | "support" | "archive" | "spam";

export interface ReplyInput {
  text: string;
  /** wrap the text in the Spylingo card */
  branded?: boolean;
  attachments?: { name: string; contentType?: string; contentBase64: string }[];
}

const MAX_FILES = 5;
const MAX_BYTES = 10 * 1024 * 1024;

/** Admin side of the Inbox: lists, a thread, status changes and replies that continue the user's own thread. */
@Injectable()
export class MailReplyService {
  constructor(
    @InjectRepository(MailThreadEntity) private readonly threads: Repository<MailThreadEntity>,
    @InjectRepository(MailMessageEntity) private readonly messages: Repository<MailMessageEntity>,
    @InjectRepository(MailAttachmentEntity) private readonly attachments: Repository<MailAttachmentEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    private readonly mail: MailService,
    @Inject(MAIL_FILES_DIR) private readonly filesDir: string,
  ) {}

  async list(opts: { filter?: ThreadFilter; q?: string; page?: number; pageSize?: number } = {}) {
    const filter = opts.filter ?? "all";
    const pageSize = Math.min(Math.max(opts.pageSize ?? 30, 1), 100);
    const page = Math.max(opts.page ?? 1, 1);
    const q = opts.q?.trim();

    const base: Record<string, unknown> =
      filter === "archive"
        ? { status: "archived" }
        : filter === "spam"
          ? { status: "spam" }
          : filter === "unread"
            ? { status: "new" }
            : filter === "school"
              ? { label: "school" }
              : filter === "support"
                ? { label: "support" }
                : {};
    // the working views never show archived or spam threads (unless asked for)
    const hide = ["archive", "spam"].includes(filter) ? {} : { status: In(["new", "answered"]) };
    const where = q
      ? [
          { ...hide, ...base, subject: ILike(`%${q}%`) },
          { ...hide, ...base, peerEmail: ILike(`%${q}%`) },
        ]
      : { ...hide, ...base };

    const [items, total] = await this.threads.findAndCount({
      where: where as never,
      order: { lastAt: "DESC" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    const unread = await this.threads.count({ where: { status: "new" } });
    return { items, total, unread, page, pageSize };
  }

  async get(id: number) {
    const thread = await this.threads.findOne({ where: { id } });
    if (!thread) throw fail(HttpStatus.NOT_FOUND, "THREAD_NOT_FOUND");
    const messages = await this.messages.find({ where: { threadId: id }, order: { createdAt: "ASC", id: "ASC" } });
    const files = messages.length ? await this.attachments.find({ where: { messageId: In(messages.map((m) => m.id)) } }) : [];
    const user = thread.peerUserId ? await this.users.findOne({ where: { id: thread.peerUserId } }) : null;
    return {
      thread,
      user: user ? { id: user.id, username: user.username, emailStatus: user.emailStatus } : null,
      messages: messages.map((m) => ({ ...m, attachments: files.filter((f) => f.messageId === m.id) })),
    };
  }

  async patch(id: number, dto: { status?: MailThreadEntity["status"]; label?: MailThreadEntity["label"] }) {
    const thread = await this.threads.findOne({ where: { id } });
    if (!thread) throw fail(HttpStatus.NOT_FOUND, "THREAD_NOT_FOUND");
    await this.threads.update(id, {
      ...(dto.status ? { status: dto.status } : {}),
      ...(dto.label ? { label: dto.label } : {}),
    });
    return { ok: true };
  }

  async attachment(id: number): Promise<{ abs: string; name: string; contentType: string }> {
    const row = await this.attachments.findOne({ where: { id } });
    if (!row) throw fail(HttpStatus.NOT_FOUND, "ATTACHMENT_NOT_FOUND");
    const abs = path.resolve(this.filesDir, row.path);
    // the stored path is ours, but a poisoned row must not read outside the storage
    if (!abs.startsWith(path.resolve(this.filesDir) + path.sep)) throw fail(HttpStatus.NOT_FOUND, "ATTACHMENT_NOT_FOUND");
    return { abs, name: row.name, contentType: row.contentType };
  }

  /**
   * Answers a thread: From support@, `In-Reply-To` = the last letter of the peer, `References` = the whole chain,
   * so Gmail and others keep it in the same conversation.
   */
  async reply(threadId: number, adminId: number, input: ReplyInput) {
    const text = String(input.text ?? "").trim();
    if (!text) throw fail(HttpStatus.BAD_REQUEST, "EMPTY_REPLY");
    const files = input.attachments ?? [];
    if (files.length > MAX_FILES) throw fail(HttpStatus.BAD_REQUEST, "TOO_MANY_FILES");
    const decoded = files.map((f) => ({ ...f, bytes: Buffer.from(f.contentBase64, "base64") }));
    if (decoded.reduce((n, f) => n + f.bytes.length, 0) > MAX_BYTES) throw fail(HttpStatus.PAYLOAD_TOO_LARGE, "FILES_TOO_BIG");

    const thread = await this.threads.findOne({ where: { id: threadId } });
    if (!thread) throw fail(HttpStatus.NOT_FOUND, "THREAD_NOT_FOUND");
    const peer = await this.users.findOne({ where: { email: thread.peerEmail } });
    if (peer && peer.emailStatus !== "ok") throw fail(HttpStatus.CONFLICT, "ADDRESS_NOT_DELIVERABLE");

    const chain = await this.messages.find({ where: { threadId }, order: { createdAt: "ASC", id: "ASC" } });
    const ids = chain.map((m) => m.messageId).filter((x): x is string => !!x);
    const lastIn = [...chain].reverse().find((m) => m.direction === "in" && m.messageId);
    const inReplyTo = lastIn?.messageId ?? ids[ids.length - 1];

    const subject = /^re:/i.test(thread.subject) ? thread.subject : `Re: ${thread.subject}`;
    const domain = (process.env.MAIL_FROM_SUPPORT ?? "").match(/@([^>\s]+)/)?.[1] ?? "spylingo.com";
    const messageId = `<${randomBytes(12).toString("hex")}@${domain}>`;
    const body = renderReply(text, !!input.branded);
    const from = process.env.MAIL_FROM_SUPPORT || "Spylingo Support <support@spylingo.com>";

    const sent = await this.mail.sendRaw({
      from,
      to: thread.peerEmail,
      subject,
      html: body.html,
      text: body.text,
      headers: {
        "Message-ID": messageId,
        ...(inReplyTo ? { "In-Reply-To": inReplyTo, References: [...new Set([...ids, inReplyTo])].join(" ") } : {}),
      },
      attachments: decoded.map((f) => ({ filename: safeName(f.name), content: f.contentBase64 })),
    });

    const message = await this.messages.save(
      this.messages.create({
        threadId,
        direction: "out",
        resendEmailId: sent.id && sent.id !== "log" ? sent.id : null,
        messageId,
        from,
        to: thread.peerEmail,
        subject,
        html: body.html,
        text: body.text,
        deliveryStatus: "sent",
        authorId: adminId,
      }),
    );
    for (const f of decoded) {
      const rel = path.join(`out-${message.id}`, `${randomBytes(6).toString("hex")}-${safeName(f.name)}`);
      await fs.mkdir(path.dirname(path.join(this.filesDir, rel)), { recursive: true });
      await fs.writeFile(path.join(this.filesDir, rel), f.bytes);
      await this.attachments.save(
        this.attachments.create({
          messageId: message.id,
          name: f.name.slice(0, 255),
          contentType: (f.contentType ?? "application/octet-stream").slice(0, 120),
          size: f.bytes.length,
          path: rel,
        }),
      );
    }
    await this.threads.update(threadId, { status: "answered", lastAt: new Date() });
    return { id: message.id };
  }
}
