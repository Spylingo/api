import { Inject, Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { promises as fs } from "fs";
import * as path from "path";
import { randomBytes } from "crypto";
import { Repository } from "typeorm";

import { MailAttachmentEntity, MailMessageEntity, MailThreadEntity, UserEntity } from "@entities";
import { safeName } from "./mail/safe-name";
import { InboundEmail, InboundSource, ResendInbound, bareAddress } from "./mail/resend-inbound";

export const INBOUND_SOURCE = "INBOUND_SOURCE";
export const MAIL_FILES_DIR = "MAIL_FILES_DIR";

export interface ResendEvent {
  type: string;
  data?: { email_id?: string; to?: string[] | string; from?: string; [k: string]: unknown };
}

/** The label of a thread: where the letter was addressed, or a delivery-failure notice. */
export function labelFor(email: Pick<InboundEmail, "from" | "to">): MailThreadEntity["label"] {
  const from = bareAddress(email.from);
  if (/^(mailer-daemon|postmaster)@/.test(from)) return "bounce";
  const local = bareAddress(email.to).split("@")[0] ?? "";
  return /^(school|academy)/.test(local) ? "school" : "support";
}

const firstTo = (to: string[] | string | undefined): string =>
  bareAddress(Array.isArray(to) ? (to[0] ?? "") : String(to ?? ""));

/** "Re: Re: Help" -> "help" */
export const normalizeSubject = (s: string): string =>
  s.replace(/^(\s*(re|fwd?|відп)\s*:\s*)+/i, "").trim().toLowerCase();

const isUnique = (e: unknown) => (e as { code?: string })?.code === "23505";

/** Admin "Inbox": incoming letters (Resend `email.received`) grouped into threads, plus delivery events. */
@Injectable()
export class MailInboxService {
  private readonly logger = new Logger(MailInboxService.name);

  constructor(
    @InjectRepository(MailThreadEntity) private readonly threads: Repository<MailThreadEntity>,
    @InjectRepository(MailMessageEntity) private readonly messages: Repository<MailMessageEntity>,
    @InjectRepository(MailAttachmentEntity) private readonly attachments: Repository<MailAttachmentEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @Inject(INBOUND_SOURCE) private readonly source: InboundSource,
    @Inject(MAIL_FILES_DIR) private readonly filesDir: string,
  ) {}

  async handle(event: ResendEvent): Promise<{ handled: boolean }> {
    const emailId = event.data?.email_id;
    switch (event.type) {
      case "email.received":
        if (!emailId) return { handled: false };
        await this.ingestReceived(emailId);
        return { handled: true };
      case "email.delivered":
        await this.markDelivery(emailId, "delivered");
        return { handled: true };
      case "email.bounced":
        await this.markDelivery(emailId, "bounced");
        // a temporary failure (full mailbox, greylisting) says nothing about the address: only hard bounces flag it
        if (String((event.data?.bounce as { type?: string } | undefined)?.type ?? "").toLowerCase() !== "transient") {
          await this.flagUser(firstTo(event.data?.to), { emailStatus: "bounced" });
        }
        return { handled: true };
      case "email.complained":
        await this.markDelivery(emailId, "complained");
        await this.flagUser(firstTo(event.data?.to), { emailStatus: "complained", newsOptIn: false });
        return { handled: true };
      default:
        return { handled: false };
    }
  }

  /** Idempotent: a repeated `email_id` returns the stored message. */
  async ingestReceived(emailId: string): Promise<MailMessageEntity> {
    const existing = await this.messages.findOne({ where: { resendEmailId: emailId } });
    if (existing) return existing;

    const mail = await this.source.fetch(emailId);
    const peer = bareAddress(mail.from);
    const found = await this.findThread(mail);
    const thread = found ?? (await this.openThread(mail, peer));

    let message: MailMessageEntity;
    try {
      message = await this.messages.save(
        this.messages.create({
          threadId: thread.id,
          direction: "in",
          resendEmailId: emailId,
          messageId: mail.messageId,
          from: peer,
          to: bareAddress(mail.to),
          subject: mail.subject.slice(0, 300),
          html: mail.html,
          text: mail.text,
          deliveryStatus: null,
        }),
      );
    } catch (e) {
      // two deliveries of the same event at once: the unique key keeps one
      if (isUnique(e)) {
        // the other delivery won: drop the empty thread this one opened
        if (!found) await this.threads.delete(thread.id);
        const again = await this.messages.findOne({ where: { resendEmailId: emailId } });
        if (again) return again;
      }
      throw e;
    }

    await this.saveAttachments(message.id, mail);
    await this.threads.update(thread.id, {
      lastAt: new Date(),
      // an answer from the peer reopens the thread, except one marked as spam
      ...(thread.status === "spam" ? {} : { status: "new" as const }),
    });
    return message;
  }

  /** In-Reply-To / References that point at a letter we know. */
  private async findThread(mail: InboundEmail): Promise<MailThreadEntity | null> {
    const ids = [mail.inReplyTo, ...mail.references].filter((x): x is string => !!x);
    for (const messageId of ids) {
      const known = await this.messages.findOne({ where: { messageId } });
      if (known) return this.threads.findOne({ where: { id: known.threadId } });
    }
    // some clients drop the headers: the same person and the same subject (without "Re:") is the same conversation
    if (ids.length || /^\s*(re|fwd?|відп)\s*:/i.test(mail.subject)) {
      const subject = normalizeSubject(mail.subject);
      const peer = bareAddress(mail.from);
      const mine = await this.threads.find({ where: { peerEmail: peer }, order: { lastAt: "DESC" } });
      return mine.find((t) => normalizeSubject(t.subject) === subject && t.status !== "spam") ?? null;
    }
    return null;
  }

  private async openThread(mail: InboundEmail, peer: string): Promise<MailThreadEntity> {
    const user = await this.users.findOne({ where: { email: peer } });
    return this.threads.save(
      this.threads.create({
        subject: mail.subject.slice(0, 300),
        peerEmail: peer,
        peerUserId: user?.id ?? null,
        label: labelFor(mail),
        status: "new",
        lastAt: new Date(),
      }),
    );
  }

  private async saveAttachments(messageId: number, mail: InboundEmail): Promise<void> {
    for (const a of mail.attachments) {
      try {
        const bytes = await this.source.download(a.downloadUrl);
        const rel = path.join(String(messageId), `${randomBytes(6).toString("hex")}-${safeName(a.name)}`);
        const abs = path.join(this.filesDir, rel);
        await fs.mkdir(path.dirname(abs), { recursive: true });
        await fs.writeFile(abs, bytes);
        await this.attachments.save(
          this.attachments.create({
            messageId,
            name: a.name.slice(0, 255),
            contentType: a.contentType.slice(0, 120),
            size: bytes.length,
            path: rel,
          }),
        );
      } catch (e) {
        // the letter itself is kept even when a file cannot be fetched
        this.logger.warn(`attachment "${a.name}" of message ${messageId} not saved: ${(e as Error).message}`);
      }
    }
  }

  private async markDelivery(emailId: string | undefined, status: "delivered" | "bounced" | "complained") {
    if (!emailId) return;
    const message = await this.messages.findOne({ where: { resendEmailId: emailId } });
    if (message?.direction === "out") await this.messages.update(message.id, { deliveryStatus: status });
  }

  private async flagUser(email: string, patch: Partial<Pick<UserEntity, "emailStatus" | "newsOptIn">>) {
    if (!email) return;
    const user = await this.users.findOne({ where: { email } });
    if (user) await this.users.update(user.id, patch);
  }
}

export const inboundSourceFactory = () => {
  const key = process.env.RESEND_API_KEY;
  if (key) return new ResendInbound(key);
  // no key (dev, CI): there is nothing to read
  return {
    fetch: async () => {
      throw new Error("RESEND_API_KEY is not set: cannot read received letters");
    },
    download: async () => {
      throw new Error("RESEND_API_KEY is not set");
    },
  } satisfies InboundSource;
};
