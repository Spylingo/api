import { Logger } from "@nestjs/common";

export interface MailMessage {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  replyTo?: string;
  /** name/value pairs Resend returns in the delivery webhooks (used to find the campaign) */
  tags?: { name: string; value: string }[];
  /** base64 content, as Resend takes it */
  attachments?: { filename: string; content: string }[];
}

export interface MailProvider {
  send(message: MailMessage): Promise<{ id: string }>;
  /** up to 100 letters in one request (Resend Batch); ids in the order of the input */
  sendBatch(messages: MailMessage[]): Promise<{ id: string }[]>;
}

/** Sends through the Resend HTTP API (no SDK: one POST). */
export class ResendProvider implements MailProvider {
  constructor(private readonly apiKey: string) {}

  async send(m: MailMessage): Promise<{ id: string }> {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: m.from,
        to: [m.to],
        subject: m.subject,
        html: m.html,
        text: m.text,
        headers: m.headers,
        reply_to: m.replyTo,
        attachments: m.attachments,
        tags: m.tags,
      }),
    });
    if (!res.ok) {
      throw new Error(`Resend responded ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const json = (await res.json()) as { id?: string };
    return { id: json.id ?? "" };
  }

  async sendBatch(messages: MailMessage[]): Promise<{ id: string }[]> {
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(
        messages.map((m) => ({
          from: m.from,
          to: [m.to],
          subject: m.subject,
          html: m.html,
          text: m.text,
          headers: m.headers,
          reply_to: m.replyTo,
          tags: m.tags,
        })),
      ),
    });
    if (!res.ok) {
      throw new Error(`Resend batch responded ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const json = (await res.json()) as { data?: { id: string }[] };
    return (json.data ?? []).map((d) => ({ id: d.id }));
  }
}

const mask = (email: string) => `${email.slice(0, 1)}***@${email.split("@")[1] ?? ""}`;

/**
 * No RESEND_API_KEY (dev, CI): the letter goes to the log.
 * Codes and links are secrets, so in production only the subject-less metadata is written.
 */
export class LogProvider implements MailProvider {
  private readonly logger = new Logger("Mail");

  constructor(private readonly write: (line: string) => void = (l) => this.logger.log(l)) {}

  async send(m: MailMessage): Promise<{ id: string }> {
    if (process.env.NODE_ENV === "production") {
      this.write(`letter not sent (no RESEND_API_KEY) -> ${mask(m.to)}`);
    } else {
      this.write(`-> ${m.to} | ${m.subject}\n${m.text}`);
    }
    return { id: "log" };
  }

  async sendBatch(messages: MailMessage[]): Promise<{ id: string }[]> {
    return Promise.all(messages.map((m) => this.send(m)));
  }
}
